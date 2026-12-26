# NPPS4 Web 管理后台（web-management）

NPPS4 Web 管理后台是基于 Vue 3 + Vite + TypeScript 构建的管理前端，对接独立的 NPPS4 Admin API（默认端口 `51377`），提供管理员登录、实时在线人数监测、日活（DAU）趋势分析、CSV 导出、官方社员数值覆写与自定义社员创建、歌曲目录管理（自制曲目创建、官方曲目覆写、谱面校验与 B-Side 轮换配置）以及道具目录管理（常规道具与 LP 回复道具的卡片式浏览、自制创建、官方覆写/还原、自定义 PNG 图标上传与安全归档/删除）功能，并支持活动配置与共享奖励模板。

---

## 全局覆盖操作

请使用支持本地覆盖的 Admin API，并先安装资源基线、设置 `static_assets.base_dir`。未配置基线时，目录及覆盖接口可能返回 HTTP `503`。登录后，各页面共用顶部的「全局覆盖状态」栏。

1. **保存编辑。** 有「保存草稿」的页面可把未完成的编辑留在当前浏览器。确认保存到服务端后，配置和源素材进入本地 `overlays.sqlite`，其他管理员可以查看和继续编辑。管理预览可能领先于游戏内容。
2. **核对范围。** 查看「覆盖版本」(`revision`)、「已应用」(`applied_revision`)、待应用数量和涉及的目录 (`dirty_domains`)。展开「查看差异」，按社员、道具、曲目、活动核对新增、更新、删除的记录类型、键和游戏影响。数量为 `diff_summary` 各目录三个列表的条目总数。操作包含所有管理员的变更，即使当前只打开了一张卡片。
3. **下载备份。** 点击「下载 SQLite 备份」获取一致的热备文件 `overlays-rev-<revision>.sqlite`，妥善保管其中的配置、源素材和快照。玩家数据库、本机草稿和资源基线需单独管理。
4. **选择操作并确认。** 下表中的每项操作都影响全部目录。完成后核对状态栏，失败时查看错误和 `apply_status`，刷新并核实结果后再决定是否重试。

| 操作 | 效果 |
| --- | --- |
| 应用变更 | 将暂存内容编译并激活。首次初始化时即使没有差异也可以应用。 |
| 放弃未应用变更 | 暂存区恢复为最近一次应用的内容，尚无快照时清空暂存区。以 `pending_apply` 判断是否还有差异，放弃后两个版本号仍可能不同。 |
| 回滚快照 | 用所选快照替换暂存内容并立即应用。按编号、版本和时间核对目标。默认「上一快照」需要至少两份留存快照。 |

### 处理并发编辑

四类目录共用一个非负整数版本，`0` 有效。打开记录或新建时记下的版本用于本次写入。状态栏刷新只更新全局状态，不能替旧表单确认新版本。即使另一位管理员只改了道具，正在编辑的曲目也可能过期。

- 收到含 `current_revision` 的 HTTP `409` 时，先保存本机草稿或另行记录输入，再主动重新加载相应记录。对照最新内容合并修改，确认后重新提交。页面不会自动重放旧请求。
- 若 `409` 列出玩家持有量、活动或目录引用，请先处理相应依赖。刷新版本无法解除这些限制。

## 1. 功能特性

- **管理员认证与会话管理**（`src/views/LoginView.vue`、`src/stores/auth.ts`、`src/router/index.ts`）
  - 管理员密码登录，基于 HttpOnly Cookie（`npps4_admin_session`）维持会话，变更请求自动附带 `X-Requested-With: XMLHttpRequest` CSRF 请求头。
  - 路由前置守卫自动校验 `/api/v1/auth/me`；接口返回 `401` 时自动清理状态并跳转 `/login`；针对 `429`（登录限流与 `Retry-After`）与 `503`（未配置管理员密码）提供中文友好提示。
- **顶部状态栏与全局控制**（`src/views/MonitorView.vue`）
  - 实时显示采集健康状态徽章（`采集正常` / `采集异常`）。
  - 提供 `自动刷新(5s)` 开关（页面处于后台 `document.hidden` 时自动暂停轮询，切回前台时立即恢复并刷新）。
  - 支持点击 `立即采样` 触发后端即时采样，并同步刷新概览与图表；支持 `退出登录`。
- **概览 KPI 卡片**（`src/components/OverviewCards.vue`）
  - **当前活跃在线**：展示 60 秒窗口去重在线人数、最近采样时间及断采告警。
  - **今日实时日活（DAU）**：展示今日 DAU、较昨日增减数值与百分比标签，以及当日数据不完整提示。
  - **监测以来在线峰值**：展示历史最高在线人数与首次达峰时间。
  - **监测以来最高日活**：展示历史最高 DAU、达峰日期与日活统计起始日。
- **实时在线人数图表**（`src/components/OnlineChart.vue`）
  - 支持 `1小时`、`24小时`、`7天`、`30天`、`全部`、`自定义`（本地日期时间选择）时间范围切换。
  - 每 5 秒自动刷新，采用 ECharts `replaceMerge: ['series']` 更新曲线并保留用户当前的 `dataZoom`（滚轮缩放与底部滑块）视图范围；仅在切换查询范围时重置缩放。
  - 触发后端降采样（`downsampled = true`）时，主线展示桶内最大值以保留峰值尖刺，同时以绿色虚线展示桶内最小值；区间数据不完整时显示失败次数与断采间隙告警。
- **日活（DAU）趋势与明细表**（`src/components/DauChart.vue`）
  - 支持 `7天`、`30天`、`90天`、`自定义`（内置最长 366 天跨度校验）。
  - 双 Y 轴图表：左轴为日活 DAU 柱状图，右轴为日内峰值在线平滑折线；不完整日以虚线描边柱和黄色空心圆点标识。
  - 支持展开/收起每日明细表格（不完整行高亮显示），并显示当前统计时区偏移。
- **鉴权 CSV 导出**（`src/api/client.ts`）
  - 通过 `fetch(..., { credentials: 'include' })` 请求 `/monitor/export/online.csv` 与 `/monitor/export/dau.csv`，解析 `Content-Disposition` 文件名后以 `Blob` 触发浏览器下载，避免直接新开链接带来的鉴权或错误页问题。
- **歌曲管理工作台**（`src/views/SongsListView.vue`、`src/views/SongEditorView.vue`、`src/api/songs.ts`）
  - **歌曲列表（`/songs`）**：支持关键词、团体、属性、来源（官方/自制）与状态筛选及分页，快速切换启用/归档状态，或触发下架/硬删除确认弹窗（`src/components/SongDeleteModal.vue`）。
  - **曲目编辑器（`/songs/new`、`/songs/:trackId`）**：编辑曲目元数据与多难度设置（`src/components/SettingPanel.vue`）、Hits / B-Side 条目（`src/components/EntryEditor.vue`）及目标奖励（`src/components/GoalRewardsEditor.vue`）；支持音频/标题图/封面上传、官方资源「还原官方」、谱面 JSON 上传与实时校验及密度直方图预览（`src/components/DensityChart.vue`）。
  - **B-Side 轮换管理弹窗**（`src/components/RotationsModal.vue`）按轮换组编辑顺序，校验组内 `base_date` 重复与周期冲突。保存后与曲目、谱面和素材一起等待全局应用。
- **社员管理**（`/members`，部署后为 `/admin/members`）
  - 登录后通过 Admin API 分页查阅（`24 / 48 / 96` 张/页，默认 `24` 张）已安装目录中的 59.4 全量 4,003 张官方卡及自制社员（`>= 1000001`）。默认展示常用四类共 3,828 张（含匹配的自制社员），练习用卡、服装卡和 LIVE ARENA 对手可单独勾选。
  - 团队下方可直接多选年级。小队筛选包含补充分类，可在「更多条件」中选择小队来源。技能筛选中仅「额外主唱技能」提供选项搜索，主搜索框可直接输入 `技能:58` 或 `主唱:40`。
  - 「特殊分组」提供成员组合、歌曲组合、联动作品和特殊身份。相同成员组合的不同名称可以搜到同一项。切换分类保留勾选，「恢复不限」清除此条件。卡片详情和主唱技能仍使用原始标签。
  - 支持中日英切换和混合检索。输入 `127` 或 `ID:132` 可跨筛选直达同一张卡，清空编号后在结果页返回并恢复原筛选、页码与觉醒预览状态。可按团体选角色，按小队和分类来源、整套或前后半、技能和主唱条件筛选；在筛选弹窗中点击「全不选」或取消勾选全部「卡片种类」会保持空结果（与「恢复不限」区分），直接按 `No.`/`ID:` 搜索仍会直达对应卡片。
  - 可切换网格与列表、查看双人合卡和原版主唱效果。头像、卡面、卡框与合卡均通过鉴权接口 `/api/v1/previews/` 加载本地多尺寸 WebP 预览；头像可用候选图均加载失败时自动回退至角色首字占位。属性与技能等级按每张卡的实际数据限制输入。可突破的 UR 支持 Lv.500，依据卡片对应的 `unit_level_limit_id` 展示突破曲线（默认曲线 1）。超过常规技能上限的数值用于预览临时提升。
  - 从卡片详情点击「编辑数值」进入 `/members/:unitId/edit`（原生占位卡 `3989` 不可编辑，返回提示阻断）；已保存的自制社员（`>= 1000001`，含 `who === 0` 在列表/筛选与无卡名时回退显示「自定义社员」）从卡片详情点击「编辑社员」（或本地有草稿时点击「继续编辑」）进入 `/members/custom/:customId/edit`。例如 No.127 对应 `/members/132/edit`。返回图鉴保留本次检索、排序、分页和筛选状态。
  - 点击「＋ 自定义社员」进入 `/members/custom/new`（已保存社员可通过 `/members/custom/:customId/edit` 按 ID 懒加载编辑）。未上传时显示白底卡面，按属性、稀有度和觉醒状态从 `/api/v1/previews/frames/` 叠加原生卡框图层。请上传不含卡框、星级和属性标识的 PNG 原画。默认共用一张原画，也可上传独立觉醒图或选择「仅觉醒」。
  - 每张卡面可选「固定尺寸」或「自由裁切」。固定尺寸要求 512 × 720 像素。自由裁切支持任意比例，在左侧卡框或放大预览中拖动原图，方向键微调，滑杆缩放至 100%–500%。100% 表示等比铺满卡框。点击「重置裁切」恢复居中。放大后可切换查看原图。
  - PNG 单张最多 20 MiB。自由裁切不限原图像素尺寸，大图需能在当前浏览器中解码。本机草稿和服务端覆盖库保留原图及取景参数。自由裁切提交时另存 512 × 720 的纯画面，预览图层不写入原画或裁切图。
  - 「社员名称」可以直接输入，也可点击「按团体选择」或按方向键 ↓ 打开图鉴同款角色选择器（仅列出已知官方角色，排除 `0` 等未知角色占位）。按团体浏览头像、搜索名字或别名，或切换到「按角色 ID」查看全部 286 个 ID。点选后填入当前语言下的名称，可继续修改。
  - 「卡片种类」沿用图鉴七类，按同种类、稀有度和属性的现有卡初始化成长、技能和主唱。选择角色名称仅填入文字。切换种类时保留兼容的手动编辑，移除不兼容内容前需确认。技能数值独立保存，不参与图鉴共用技能同步。
  - 通常卡和活动卡默认可觉醒，特典卡默认仅觉醒，三者均可切换。只向觉醒栏上传图片会自动勾选「仅觉醒」。BOX 限定卡和服装卡固定为仅觉醒 UR。练习用卡和 LIVE ARENA 对手只有一个状态，没有觉醒阶段。
  - 练习用卡、服装卡和 LIVE ARENA 对手只编辑 Lv.1 数值，无主唱。练习用卡可选技能经验模板，部分稀有度支持 All 属性。服装卡和对手没有卡片技能。
  - 「保存草稿」将原图和编辑内容保存在本机 IndexedDB。新建页保留一份草稿，已保存的社员各有独立草稿。确认创建后可从「已创建的社员」再次打开。遇到版本冲突时先保存草稿，再「刷新版本」并核对修改。「载入已保存版本」会重置当前编辑。
  - 编辑已保存的自定义社员时可选择「删除社员」。确认后若有玩家持有或活动引用，页面会显示玩家数、持有张数及活动引用明细，不能强制删除。删除成功后仍需全局应用。
  - 「基础属性」默认使用「原版成长」。修改常规满级的 HP、Smile、Pure 或 Cool 后，同一属性在各级按相同差值增减。仅有 Lv.1 的卡直接编辑该级。
  - 「自定义成长」可添加或删除关键等级。对修改过的属性，在相邻关键等级之间线性插值并四舍五入。其余区间和属性沿用「原版成长」的结果。
  - 「逐级编辑」在自定义成长的结果上覆盖指定等级。批量调整支持固定增减、按比例调整（110% 表示提高 10%）、保留两端的区间插值和还原区间。可撤销最近一次批量操作。
  - 切换模式保留各模式的输入，预览只显示所选模式的结果。拖动成长曲线下方的滑块可对照各等级的原值和编辑值。技能参数按等级单独修改，主唱技能保留原属性和目标。点击「查看改动」可定位到各模式的修改项。
  - 发动阈值随技能显示秒、NOTE、COMBO、分、PERFECT 或星星 PERFECT。连锁发动不显示阈值。技能经验保留原值，载入旧草稿时会忽略经验改动并保留其他有效修改。
  - 「更改技能类型」按 59.4 图鉴中的效果和发动条件筛选模板，载入各等级的参数。填写栏下方按等级对照原版技能与当前值，标明原技能缺少的等级。原有技能名称与共用范围保留。
  - 共用技能默认只改当前卡。选择同步后，以 `GET /api/v1/members/{unit_id}/overrides` 返回的 `original_peer_ids` 为准，按需载入同组原版基线和已保存的修改。即使技能已被覆盖，也按原版分组。同组版本不一致时请重新加载并核对。提交前确认完整同组范围。模板不同的卡会替换整套技能参数，模板相同的卡只同步有变化的参数。其他卡的基础属性、成长和主唱设置保持不变。
  - 「保存草稿」仅写入当前浏览器。「保存覆盖配置」经确认后调用 `PUT /api/v1/members/{unit_id}/overrides`，将本卡修改及确认同步的同组技能写入服务端覆盖库。「恢复原值」后保存可清除玩法覆盖，其他元数据与素材覆盖保留。保存不会直接修改玩家数据库。
  - 单卡详情可对照覆盖配置与原版基线。若无法安全取得原版成长或技能表，详情页会提示，编辑器阻止基于错误基线编辑。自定义社员的原图和裁切结果可通过鉴权接口重新读取。
- **道具管理工作台**（`src/views/ItemsListView.vue`、`src/views/ItemEditorView.vue`、`src/api/items.ts`）
  - **卡片式道具列表（`/items`）**：提供「常规道具 (`general`)」与「LP 回复道具 (`recovery`)」主标签页，支持关键词、子类型、来源（官方/自制）与状态（活跃/已归档）筛选（持久化至 `sessionStorage`），响应式卡片网格（`src/components/ItemCard.vue`，默认 `24 / 48 / 96` 卡片分页），展示图标预览（含加载失败占位）、来源/覆写/归档徽章、子类型与效果摘要（如 `LP +100%`）、游戏内可用状态徽章，以及编辑/归档/删除快捷操作（核心货币 ID `2/3/4` 锁定保护）。
  - **分栏式道具编辑器（`/items/new/:kind`、`/items/:kind/:itemId`）**：左栏实时预览 `ItemCard` 与多槽位图标（支持复用官方路径或上传/移除自定义 PNG 覆写）；右栏分组编辑基础元数据、`recovery` / `general` 参数及可折叠扩展子表（`buff`、`unit_reinforce`、`unit_enhance`、`change_delegate`、`user_rank_up`、`item_exchange`、`lottery_ticket`、`expire`）；官方道具支持「还原官方」至 59.4 基线。
  - **归档与安全硬删除弹窗**（`src/components/ItemDeleteModal.vue`）展示持有玩家数、持有总量与静态引用（`static_references`）。仅对允许强制删除的自制道具提供二次确认（`force=true`）。遇到 `forceable: false` 时须先解除引用，例如 `item_exchange` 中的关联。

---

## 2. 技术栈与视觉主题

### 2.1 技术栈

| 类别 | 技术选型 | 版本（`package.json`） |
| --- | --- | --- |
| 框架 | Vue 3 | `^3.5.13` |
| 构建工具 | Vite + `@vitejs/plugin-vue` | `^6.0.0` / `^5.2.1` |
| 语言与类型检查 | TypeScript + `vue-tsc` | `~5.6.3` / `^2.1.10` |
| 状态管理 | Pinia | `^2.2.6` |
| 路由 | Vue Router | `^4.5.0` |
| UI 样式 | Bulma（纯 CSS） | `^1.0.2` |
| 图表库 | ECharts（按需引入） | `^5.5.1` |

ECharts 在 `src/components/echarts-setup.ts` 中按需注册 `BarChart`、`LineChart`、`GridComponent`、`LegendComponent`、`TooltipComponent`、`MarkPointComponent`、`DataZoomComponent` 与 `CanvasRenderer`。

### 2.2 主题配色（`src/styles/theme.css`）

界面采用 Smile / Pure / Cool 三属性主题色搭配暖奶油底色：

| CSS 变量 | 色值 | 用途 |
| --- | --- | --- |
| `--smile` / `--smile-soft` | `#ff4f9a` / `#ffe3f0` | 主品牌强调色、DAU 柱状图、Active 标签 |
| `--pure` / `--pure-soft` | `#1fbf75` / `#dcf7ea` | 采集正常状态、今日 DAU 卡片、降采样最小值虚线 |
| `--cool` / `--cool-soft` | `#2d9cf0` / `#deefff` | 实时在线折线、日内峰值折线、在线峰值卡片 |
| `--brand` | `#ff6699` | 品牌辅助色（最高日活卡片使用 `#b36bff`） |
| `--cream` / `--card-bg` | `#fff9f3` / `#ffffff` | 页面暖白底色与卡片背景 |
| `--ink` / `--ink-soft` | `#2b2d42` / `#6b7089` | 主文本与次级文本 |
| `--border` | `#f1e4e0` | 卡片边框与图表网格分割线 |

同时通过 `--bulma-primary-*`（`335deg`）、`--bulma-link-*`（`205deg`）、`--bulma-success-*`（`154deg`）覆盖 Bulma 默认色板。

---

## 3. 目录结构

```text
web-management/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
└── src/
    ├── App.vue
    ├── env.d.ts
    ├── main.ts
    ├── itemUtils.ts              # 道具类型、校验、效果摘要与 409 冲突解析辅助函数
    ├── rotationUtils.ts          # B-Side 轮换日期与周期计算辅助函数
    ├── utils.ts
    ├── api/
    │   ├── catalog.ts            # 社员目录分页查询、单卡详情与统一预览 URL 封装
    │   ├── client.ts             # fetch 封装、CSRF 头注入、AbortSignal 与 Blob CSV 下载
    │   ├── customMembers.ts      # 自制社员按 ID 读取、创建、更新、删除与原图获取
    │   ├── events.ts             # 活动摘要、懒加载详情/模板、发布预览与生命周期操作
    │   ├── items.ts              # 道具目录 CRUD、归档、还原与安全删除 API 封装
    │   ├── members.ts            # 社员覆盖配置按 ID 读取与版本校验保存
    │   ├── monitor.ts            # 监测接口类型定义与请求函数
    │   ├── overlays.ts           # 全局状态、版本校验、应用、放弃、回滚与 SQLite 导出
    │   └── songs.ts              # 歌曲管理、谱面校验与轮换配置
    ├── components/
    │   ├── AppLayout.vue         # 公共顶部导航栏与页面容器
    │   ├── DauChart.vue          # DAU 双轴趋势图、明细表与导出
    │   ├── DensityChart.vue      # 谱面音符密度直方图
    │   ├── EntryEditor.vue       # Hits / B-Side 可游玩条目编辑器
    │   ├── GoalRewardsEditor.vue # 目标奖励列表与 JSON 编辑器
    │   ├── ItemCard.vue          # 道具卡片组件（列表与编辑器实时预览复用）
    │   ├── ItemDeleteModal.vue   # 道具归档与安全硬删除确认弹窗（含 409 强制确认）
    │   ├── OnlineChart.vue       # 实时在线曲线、缩放保持与导出
    │   ├── OverviewCards.vue     # 顶部 4 张 KPI 概览卡片
    │   ├── OverlayBar.vue        # 全站共享的覆盖状态、差异与恢复操作
    │   ├── RotationsModal.vue    # B-Side 轮换管理弹窗
    │   ├── SettingPanel.vue      # 单个难度配置、封面与谱面面板
    │   ├── SongDeleteModal.vue   # 曲目下架与硬删除确认弹窗
    │   ├── songEditorTypes.ts    # 曲目编辑器草稿模型与辅助函数
    │   └── echarts-setup.ts      # ECharts 按需注册与调色板常量
    ├── events/                   # 活动配置编辑器（懒加载详情/模板/曲目/道具与奖励表导入）
    ├── members/                  # 社员分页检索、按需加载器、59.4 静态分类索引（taxonomy.json）与编辑器组件
    ├── router/
    │   └── index.ts              # 路由表与登录守卫（/monitor、/events、/songs/*、/items/*、/members/*）
    ├── stores/
    │   ├── auth.ts               # 管理员认证状态与 401 全局拦截
    │   └── overlays.ts           # 全局覆盖状态刷新与会话清理
    ├── styles/
    │   └── theme.css             # 主题 CSS 变量与卡片/网格/登录页样式
    └── views/
        ├── EventsView.vue        # 活动配置与按需挂载的社员选择器宿主视图
        ├── ItemEditorView.vue    # 分栏式新建自制道具与道具编辑页
        ├── ItemsListView.vue     # 卡片式道具列表与筛选工作台
        ├── LoginView.vue         # 管理员登录页
        ├── MemberEditorView.vue  # 社员覆盖与自制社员编辑路由入口（含 3989 阻断）
        ├── MembersListView.vue   # 社员管理工作台与 KeepAlive 状态容器
        ├── MonitorView.vue       # 监测主工作台
        ├── SongsListView.vue     # 歌曲列表与筛选工作台
        └── SongEditorView.vue    # 新增自制曲与曲目编辑页
tests/
├── catalogMigration.test.mjs     # 社员/活动懒加载、统一预览与本地覆盖契约测试
├── customMembers.test.mjs        # 自制社员 7 类预设、自由裁切与本地化测试
├── event-lifecycle-overlay.test.mjs # 活动生命周期与全局版本测试
├── event-publication.test.js     # 活动发布阶段与时间窗口计算测试
├── event-song-recovery.test.mjs  # 活动草稿独立恢复、曲目/谱面重试与按需补全测试
├── events.test.mjs               # 活动配置、版本冲突与奖励解析测试
├── fixtures/
│   └── memberCatalogFixture.json # 供单元测试使用的精简 59.4 API 契约夹具
├── growth.test.mjs               # 社员成长曲线、插值与批量调整测试
├── itemUtils.test.mjs            # 道具辅助函数与校验/409 解析单元测试
├── memberEditor.test.mjs         # 数值校验、技能字段与本地草稿隔离测试
├── memberOverrides.test.mjs      # 社员技能模板与覆写同步测试
├── memberSkillSync.test.mjs      # 同组技能确认同步与回滚保护测试
├── memberStorage.test.mjs        # 按 ID 覆盖与自制社员读写请求测试
├── members.test.mjs              # 社员检索、分类、合卡与分页回归测试
├── overlayApi.test.mjs           # 全局覆盖操作、冲突与备份测试
├── randomChart.test.mjs          # 随机谱面校验单元测试
└── rotationUtils.test.mjs        # B-Side 轮换日期与周期单元测试
```

---

## 4. 本地开发指南

### 4.1 安装依赖

与 CI 一致，使用 Node.js 22 和锁文件安装依赖。

```bash
npm ci
```

> 提示：本项目依赖均为纯 JS/TS/CSS 包。如果在部分环境下执行 `npm install` 时因 `node-gyp` 或 postinstall 脚本卡住，可使用以下命令跳过安装脚本：
> ```bash
> npm install --ignore-scripts
> ```

### 4.2 API 代理配置

`vite.config.ts` 默认在 `5173` 端口启动开发服务器，并将所有 `/api` 请求代理到 `http://127.0.0.1:51377`。如需指向其他后端地址，可通过环境变量 `VITE_API_TARGET` 指定：

```bash
VITE_API_TARGET=http://127.0.0.1:51377 npm run dev
```

### 4.3 常用脚本

```bash
# 启动开发服务器（http://localhost:5173）
npm run dev

# 运行单元测试（Node 内置测试运行器）
npm test

# 仅执行 TypeScript / Vue 类型检查
npm run typecheck

# 类型检查并构建生产包（输出至 dist/）
npm run build

# 本地预览生产构建产物
npm run preview
```

### 4.4 管理与覆盖接口

前端 `src/api/` 对接 Admin API 的以下鉴权接口（变更请求自动附带 `X-Requested-With: XMLHttpRequest`）：

- **全局覆盖** 通过 `GET /api/v1/overlays/status` 读取状态，通过 `POST /api/v1/overlays/apply`、`POST /api/v1/overlays/discard`、`POST /api/v1/overlays/rollback` 操作全部目录，通过 `GET /api/v1/overlays/export` 下载 SQLite 热备。选择回滚目标时传入 `snapshots` 中的 `snapshot_id`，省略则使用上一快照。
- **版本校验** 目录变更及全局操作在 JSON 请求体中提交 `expected_revision`，`DELETE` 通过查询参数 `?expected_revision=` 传入。
- **统一本地预览**：`GET /api/v1/previews/{path}?variant=thumb|medium|card|full`（鉴权返回本地构建的多尺寸 WebP 预览，覆盖官方卡面/头像、卡框图层、自制社员成图、道具、曲目封面与活动横幅/背景）
- **社员目录与编辑器（`src/api/catalog.ts`、`src/api/members.ts`、`src/api/customMembers.ts`）**：`GET /api/v1/members/catalog`、`GET /api/v1/members/catalog/{unit_id}`、`GET /api/v1/members/{unit_id}/overrides`、`PUT /api/v1/members/{unit_id}/overrides`、`GET /api/v1/members/custom`、`POST /api/v1/members/custom`、`GET /api/v1/members/custom/{unit_id}`、`PUT /api/v1/members/custom/{unit_id}`、`DELETE /api/v1/members/custom/{unit_id}`、`GET /api/v1/members/custom/{unit_id}/art/{slot}`
- **活动配置（`src/api/events.ts`）**：`GET /api/v1/events`、`GET /api/v1/events/{event_id}`、`GET /api/v1/events/{event_id}/images`、`GET /api/v1/events/templates/{template_id}`、`GET /api/v1/songs/{track_id}`（按需补全曲目谱面 ID 与滑键/AC 标记）、`PUT /api/v1/events`、`PUT /api/v1/events/templates`、`POST /api/v1/events/{event_id}/{action}`、`GET /api/v1/events/deployment`、`GET /api/v1/events/presets/{kind}`
- **曲目与谱面（`src/api/songs.ts`）**：`GET /api/v1/songs`、`POST /api/v1/songs`、`GET /api/v1/songs/{track_id}`、`PUT /api/v1/songs/{track_id}`、`PATCH /api/v1/songs/{track_id}/status`、`DELETE /api/v1/songs/{track_id}`、`GET /api/v1/songs/{track_id}/charts/{filename}`
- **校验、模板、资源预览与轮换**：`POST /api/v1/songs/validate-beatmap`、`GET /api/v1/songs/reward-templates`、`GET /api/v1/songs/preview-asset`、`GET /api/v1/songs/rotations`、`PUT /api/v1/songs/rotations`
- **道具目录管理（`src/api/items.ts`）**：`GET /api/v1/items`、`GET /api/v1/items/{kind}/{item_id}`、`POST /api/v1/items/{kind}`、`PUT /api/v1/items/{kind}/{item_id}`、`PATCH /api/v1/items/{kind}/{item_id}/archive`、`POST /api/v1/items/{kind}/{item_id}/restore`、`DELETE /api/v1/items/{kind}/{item_id}`、`GET /api/v1/items/assets/{path}`

### 4.5 社员目录数据与预览来源

前端不再内嵌全量 `catalog-59.4.json`、静态卡框图片或外链第三方图床：社员目录列表、分面计数、单卡成长/技能/合卡详情以及本地 WebP 预览均在登录后从服务端 Admin API（`/api/v1/members/catalog*` 与 `/api/v1/previews/*`）按需获取；`src/members/taxonomy.json` 仅保留 59.4 固定的角色、标签、套卡与 7 类卡片基线索引（共用技能同组由服务端 `GET /api/v1/members/{unit_id}/overrides` 返回的 `original_peer_ids` 提供）。图鉴原值只读，编辑器在独立副本中预览草稿，图片不可用时仍可查阅数值或重试加载。单元测试使用 `tests/fixtures/memberCatalogFixture.json` 与模拟的 Admin API 响应执行。

---

## 5. 生产环境部署指南

### 标签发布与校验

[发布工作流](.github/workflows/ci-release.yml) 针对 `main` 推送、面向 `main` 的 PR、手动运行和 `v*` 标签推送执行类型检查、测试、构建及打包校验。只有通过验证的新标签推送可以发布。标签采用 `vX.Y.Z`（如 `v1.2.3`），每段均为十进制整数，除单个零外不能有前导零，无预发布或构建后缀。强制更新、标签移动、已有同版本 Release 或草稿、版本查询失败都会阻止发布。

流水线按 `/admin/` 构建，校验构建任务传来的三个文件，创建草稿后回读附件复验，全部通过才正式发布。不会更新滚动版本。版本选择以明确的 Release 标签为准。

| 附件 | 核对内容 |
| --- | --- |
| `web-management-dist.zip` | 唯一的 ZIP，根目录直接包含 `index.html` 和 `assets/`，没有外层 `dist/`。 |
| `manifest.json` | `revision` 为源码提交哈希，与目录编辑的整数版本无关。另含 UTC 时间 `built_at`、`base_path`、`filename` 和 ZIP 的 `sha256`。 |
| `SHA256SUMS` | 同时包含 ZIP 和清单的 SHA-256 摘要。 |

要在本地复现校验，在同一源码提交下使用 Node.js 22 和 Python 3.12+，将成品输出到空目录。

```bash
npm ci
npm run typecheck
npm test
npx --no-install vite build --base=/admin/ --outDir dist
python .github/scripts/web_bundle.py pack --dist dist --directory release-files --revision "$(git rev-parse HEAD)"
python .github/scripts/web_bundle.py verify --directory release-files --revision "$(git rev-parse HEAD)"
```

### 安装管理前端

选择与服务端本地覆盖接口兼容的前端版本，记录两个应用各自的版本，以便一起恢复。现有 `deploy` 的自动更新通道尚未切换到版本标签。下列操作适用于独立部署。

1. 在已安装服务端依赖的 Linux 环境中，从 `server` 目录运行以下任一命令。将 `v1.2.3` 替换为实际前端标签，`<slug>` 替换为管理前端的完整仓库标识。离线安装时将同一版本的三个附件放入 `release-files/`，即便指定 ZIP 路径也要保留相邻的摘要文件和清单。

   ```bash
   python -m npps4.static_assets.fetch web --tag v1.2.3 --dest ./web-cache --repo <slug>
   python -m npps4.static_assets.fetch web --tag v1.2.3 --dest ./web-cache --from-dir ./release-files --keep 2
   ```

   安装器检查唯一 ZIP 的校验条目、逐项核对摘要并验证根目录的 `index.html`，成功后切换 `web-cache/current`。直接从源码部署时也可使用上面的 `/admin/` 构建产物 `dist/`。`npm run build` 默认使用站点根路径。

2. **配置 Nginx 反向代理（同源 + HTTPS）**。让站点根目录的 `admin` 指向 `web-cache/current` 或对应的 `dist/`。以下示例将 `/admin/` 下的前端路由回退到入口页，并把 `/api/` 转发至 Admin API。

   ```nginx
   server {
       listen 443 ssl http2;
       server_name admin.example.com;

       ssl_certificate     /path/to/fullchain.pem;
       ssl_certificate_key /path/to/privkey.pem;

       root /path/to/site;
       index index.html;

       location = /admin { return 308 /admin/; }
       location /admin/assets/ { try_files $uri =404; }
       location /admin/ {
           try_files $uri $uri/ /admin/index.html;
       }

       location /api/ {
           proxy_pass http://127.0.0.1:51377;
           proxy_set_header Host $host;
           proxy_set_header X-Real-IP $remote_addr;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto $scheme;
       }
   }
   ```

3. **开启 HTTPS Cookie 安全标记**：
   通过 HTTPS 对外提供服务时，请同步在服务端 `config.toml` 的 `[admin_api]` 节中开启：
   ```toml
   [admin_api]
   cookie_secure = true
   ```

---

## 6. 活动配置

登录后打开「活动配置」（路由 `/events`，部署在 `/admin/` 下时为 `/admin/events`）。页面初次进入通过 `GET /api/v1/events` 获取活动摘要、模板摘要及日服参考表，通过 `GET /api/v1/events/deployment` 核对排期与生效信息，无须拉取全量社员、曲目或道具目录；本机 IndexedDB 草稿会独立于曲目请求即时恢复，未解析的旧版谱面引用在加载或失败期间保留为「待加载」，曲目列表或单曲谱面（含 Score Match）临时失败时可通过「重试」重新拉取而不丢失当前编辑与团体选择，且从首步草稿进入奖励或核对页时按需补全焦点卡与奖励卡；打开或复制已保存活动时再懒加载 `GET /api/v1/events/{id}`、活动图片（`GET /api/v1/events/{id}/images`）、启用曲目摘要、活跃道具及引用卡片，并按需调用 `GET /api/v1/songs/{track_id}` 补全引用曲目与当前选曲页的真实谱面 ID、`s_rank_combo` 与滑键/AC 标记（不提前构造占位谱面 ID 或拉取全部曲目详情）；打开模板或套用预览时按需获取 `/api/v1/events/templates/{id}`（未编辑前自动填充加载的奖励行，加载期间若有修改则保留用户输入），焦点卡与附加奖励卡位均通过按需挂载的分页 `MemberWorkspace` 选卡（禁止选择占位卡 `3989`）。六种玩法的日服奖励可按场景预览和复制，也可按类别导入 Excel 或 CSV。

- 「保存草稿」将当前活动和原始素材保存在该浏览器的 IndexedDB 中，同一页面路径保留一份草稿。
- 「保存模板」通过 `PUT /api/v1/events/templates` 保存共享模板。重新打开活动时可以看到应用过的模板版本。模板更新不会自动改变已有活动的奖励。
- 核对活动内容及素材后通过 `PUT /api/v1/events` 保存。新建时一并提交两张 1380 × 640 PNG 成品，修改时只上传更换的图片。保存只暂存配置，不启动排期或发放奖励。
- 从「已保存活动」重新打开配置。保存时会核对活动自身的文档版本，另用全局覆盖版本作为 `expected_revision`。出现版本冲突时保留草稿或记下模板修改，重新打开最新内容后核对。
- 在时间设置中指定预告提前量和玩法规则。高级设置使用 JSON。CF 每轮填写曲目 ID 列表，空列表使用该难度的全部可用曲目。显示名称对应多个奖品时，在玩法规则中填写实际奖励，如 `u50`、`general:3` 或 `recovery:1`。
- 在「已保存活动」查看缩略预览图、排期校验及保存、发布、生效三个版本。先执行「发布预览」，确认发布后还需在全局覆盖栏应用变更，最后核对生效版本。撤回、归档和删除等变更也需应用。
- 「紧急终止」成功后立即阻止新会话，排期变更仍需全局应用。报错时终止记录可能已保存，请先刷新并核对已保存活动与排期状态，再决定是否重试。
- 预告前可撤回，预告后锁定玩法、奖励和曲池。进行中可延长时间或紧急终止。终止保留结算宽限和领奖截止时间。关闭后可归档，仅从未发布的活动可删除。散步拉力赛暂不开放发布。
