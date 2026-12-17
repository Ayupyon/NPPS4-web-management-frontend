# NPPS4 Web 管理后台（web-management）

NPPS4 Web 管理后台是基于 Vue 3 + Vite + TypeScript 构建的管理前端，对接独立的 NPPS4 Admin API（默认端口 `51377`），提供管理员登录、实时在线人数监测、日活（DAU）趋势分析、CSV 导出、歌曲目录管理（自制曲目创建、官方曲目覆写、谱面校验与 B-Side 轮换配置）以及道具目录管理（常规道具与 LP 回复道具的卡片式浏览、自制创建、官方覆写/还原、自定义 PNG 图标上传与安全归档/删除）功能，并支持活动配置与共享奖励模板。

---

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
  - **B-Side 轮换管理弹窗**（`src/components/RotationsModal.vue`）：在线编辑 `songs/global/rotations.json`，校验轮换组与 `base_date` 唯一性并提交至 GitHub。
  - **顶部静态资源同步栏**（`src/components/AssetsSyncBar.vue`）：展示服务器当前加载的 catalog 版本、GitHub 最新 commit 与构建工作流状态，支持点击「立即同步到服务器」触发服务端同步。
- **社员管理**（`/members`，部署后为 `/admin/members`）
  - 登录后可查阅 59.4 的 4,003 张卡。默认展示常用四类共 3,828 张，练习用卡、服装卡和 LIVE ARENA 对手可单独勾选。
  - 团队下方可直接多选年级。小队筛选包含补充分类，可在「更多条件」中选择小队来源。技能筛选中仅「额外主唱技能」提供选项搜索，主搜索框可直接输入 `技能:58` 或 `主唱:40`。
  - 「特殊分组」提供成员组合、歌曲组合、联动作品和特殊身份。相同成员组合的不同名称可以搜到同一项。切换分类保留勾选，「恢复不限」清除此条件。卡片详情和主唱技能仍使用原始标签。
  - 支持中日英切换和混合检索。输入 `127` 或 `ID:132` 可跨筛选直达同一张卡，清空编号返回原筛选。可按团体选角色，按小队和分类来源、整套或前后半、技能和主唱条件筛选。
  - 可切换网格与列表、查看双人合卡和原版主唱效果。属性与技能等级按每张卡的实际数据限制输入。可突破的 UR 支持 Lv.500，默认使用突破曲线 1。超过常规技能上限的数值用于预览临时提升。
  - 从卡片详情点击「编辑数值」进入 `/members/:unitId/edit`。例如 No.127 对应 `/members/132/edit`。返回图鉴保留本次检索和分页。
  - 点击「＋ 自定义社员」进入 `/members/custom/new`。未上传时显示白底卡面，按属性、稀有度和觉醒状态叠加客户端卡框。请上传不含卡框、星级和属性标识的 PNG 原画。默认共用一张原画，也可上传独立觉醒图或选择「仅觉醒」。
  - 每张卡面可选「固定尺寸」或「自由裁切」。固定尺寸要求 512 × 720 像素。自由裁切支持任意比例，在左侧卡框或放大预览中拖动原图，方向键微调，滑杆缩放至 100%–500%。100% 表示等比铺满卡框。点击「重置裁切」恢复居中。放大后可切换查看原图。
  - PNG 单张最多 20 MiB。自由裁切不限原图像素尺寸，大图需能在当前浏览器中解码。草稿和仓库保留原图及取景参数。自由裁切提交时另存 512 × 720 的纯画面，预览图层不写入原画或裁切图。
  - 「社员名称」可以直接输入，也可点击「按团体选择」或按方向键 ↓ 打开图鉴同款角色选择器。按团体浏览头像、搜索名字或别名，或切换到「按角色 ID」查看全部 286 个 ID。点选后填入当前语言下的名称，可继续修改。
  - 「卡片种类」沿用图鉴七类，按同种类、稀有度和属性的现有卡初始化成长、技能和主唱。选择角色名称仅填入文字。切换种类时保留兼容的手动编辑，移除不兼容内容前需确认。技能数值独立保存，不参与图鉴共用技能同步。
  - 通常卡和活动卡默认可觉醒，特典卡默认仅觉醒，三者均可切换。只向觉醒栏上传图片会自动勾选「仅觉醒」。BOX 限定卡和服装卡固定为仅觉醒 UR。练习用卡和 LIVE ARENA 对手只有一个状态，没有觉醒阶段。
  - 练习用卡、服装卡和 LIVE ARENA 对手只编辑 Lv.1 数值，无主唱。练习用卡可选技能经验模板，部分稀有度支持 All 属性。服装卡和对手没有卡片技能。
  - 「保存草稿」将原图和编辑内容保存在本机 IndexedDB。新建页保留一份草稿，已提交的社员各有独立草稿。确认创建后可从「已创建的社员」再次打开。仓库冲突时先刷新版本，再选择保留编辑或载入仓库版本。
  - 「基础属性」默认使用「原版成长」。修改常规满级的 HP、Smile、Pure 或 Cool 后，同一属性在各级按相同差值增减。仅有 Lv.1 的卡直接编辑该级。
  - 「自定义成长」可添加或删除关键等级。对修改过的属性，在相邻关键等级之间线性插值并四舍五入。其余区间和属性沿用「原版成长」的结果。
  - 「逐级编辑」在自定义成长的结果上覆盖指定等级。批量调整支持固定增减、按比例调整（110% 表示提高 10%）、保留两端的区间插值和还原区间。可撤销最近一次批量操作。
  - 切换模式保留各模式的输入，预览只显示所选模式的结果。拖动成长曲线下方的滑块可对照各等级的原值和编辑值。技能参数按等级单独修改，主唱技能保留原属性和目标。点击「查看改动」可定位到各模式的修改项。
  - 发动阈值随技能显示秒、NOTE、COMBO、分、PERFECT 或星星 PERFECT。连锁发动不显示阈值。技能经验保留原值，载入旧草稿时会忽略经验改动并保留其他有效修改。
  - 「更改技能类型」按 59.4 图鉴中的效果和发动条件筛选模板，载入各等级的参数。填写栏下方按等级对照原版技能与当前值，标明原技能缺少的等级。原有技能名称与共用范围保留。
  - 共用技能默认只改当前卡。同步时核对原技能 ID、稀有度、特典身份及头像。模板不同的卡会替换整套技能参数，模板相同的卡只同步有变化的参数。其他卡的基础属性、成长和主唱设置保持不变。
  - 「保存草稿」仅写入当前浏览器。「保存覆盖配置」经确认后调用 Admin API，把本卡的修改以及确认的同组技能写入 static-resources。两种保存操作独立，保存后均回到单卡模式。「恢复原值」后保存覆盖配置可移除仓库中本卡的修改。
  - 有仓库配置时优先载入，仍可显式载入不同的本地草稿。版本冲突时保留输入，刷新版本后核对再保存。卡片详情可切换覆盖配置和原版数据，检索仍以 59.4 图鉴为准。保存配置不会直接修改游戏数据库。
- **道具管理工作台**（`src/views/ItemsListView.vue`、`src/views/ItemEditorView.vue`、`src/api/items.ts`）
  - **卡片式道具列表（`/items`）**：复用 `AssetsSyncBar.vue`，提供「常规道具 (`general`)」与「LP 回复道具 (`recovery`)」主标签页，支持关键词、子类型、来源（官方/自制）与状态（活跃/已归档）筛选（持久化至 `sessionStorage`），响应式卡片网格（`src/components/ItemCard.vue`，默认 `24 / 48 / 96` 卡片分页），展示图标预览（含加载失败占位）、来源/覆写/归档徽章、子类型与效果摘要（如 `LP +100%`）、游戏内可用状态徽章，以及编辑/归档/删除快捷操作（核心货币 ID `2/3/4` 锁定保护）。
  - **分栏式道具编辑器（`/items/new/:kind`、`/items/:kind/:itemId`）**：左栏实时预览 `ItemCard` 与多槽位图标（支持复用官方路径或上传/移除自定义 PNG 覆写）；右栏分组编辑基础元数据、`recovery` / `general` 参数及可折叠扩展子表（`buff`、`unit_reinforce`、`unit_enhance`、`change_delegate`、`user_rank_up`、`item_exchange`、`lottery_ticket`、`expire`）；官方道具支持「还原官方」至 59.4 基线。
  - **归档与安全硬删除弹窗**（`src/components/ItemDeleteModal.vue`）：展示玩家持有统计（`owner_count`、`total_amount`）与静态引用（`static_references`），支持归档切换与自制道具硬删除（完整处理 HTTP `409` 可强制确认 `force=true` 与不可强制删除 `forceable: false` 的 `item_exchange` 引用阻断流程）。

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

界面配色灵感源自 `card.ganbaru.by`（Smile / Pure / Cool 三属性主题色搭配暖奶油底色）：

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
    │   ├── client.ts             # fetch 封装、CSRF 头注入、错误处理与 Blob CSV 下载
    │   ├── items.ts              # 道具目录 CRUD、归档、还原与安全删除 API 封装
    │   ├── monitor.ts            # 监测接口类型定义与请求函数
    │   └── songs.ts              # 歌曲管理、谱面校验、轮换配置与资源同步 API 封装
    ├── components/
    │   ├── AppLayout.vue         # 公共顶部导航栏与页面容器
    │   ├── AssetsSyncBar.vue     # 静态资源同步状态栏与手动同步触发
    │   ├── DauChart.vue          # DAU 双轴趋势图、明细表与导出
    │   ├── DensityChart.vue      # 谱面音符密度直方图
    │   ├── EntryEditor.vue       # Hits / B-Side 可游玩条目编辑器
    │   ├── GoalRewardsEditor.vue # 目标奖励列表与 JSON 编辑器
    │   ├── ItemCard.vue          # 道具卡片组件（列表与编辑器实时预览复用）
    │   ├── ItemDeleteModal.vue   # 道具归档与安全硬删除确认弹窗（含 409 强制确认）
    │   ├── OnlineChart.vue       # 实时在线曲线、缩放保持与导出
    │   ├── OverviewCards.vue     # 顶部 4 张 KPI 概览卡片
    │   ├── RotationsModal.vue    # B-Side 轮换管理弹窗
    │   ├── SettingPanel.vue      # 单个难度配置、封面与谱面面板
    │   ├── SongDeleteModal.vue   # 曲目下架与硬删除确认弹窗
    │   ├── songEditorTypes.ts    # 曲目编辑器草稿模型与辅助函数
    │   └── echarts-setup.ts      # ECharts 按需注册与调色板常量
    ├── members/                  # 社员图鉴数据、检索、三语文案与详情组件
    ├── router/
    │   └── index.ts              # 路由表与登录守卫（/monitor、/songs/*、/items/*、/members）
    ├── stores/
    │   └── auth.ts               # 管理员认证状态与 401 全局拦截
    ├── styles/
    │   └── theme.css             # 主题 CSS 变量与卡片/网格/登录页样式
    └── views/
        ├── ItemEditorView.vue    # 分栏式新建自制道具与道具编辑页
        ├── ItemsListView.vue     # 卡片式道具列表与筛选工作台
        ├── LoginView.vue         # 管理员登录页
        ├── MemberEditorView.vue  # 卡片数值编辑与本地草稿
        ├── MembersListView.vue   # 社员管理与图鉴数据按需加载
        ├── MonitorView.vue       # 监测主工作台
        ├── SongsListView.vue     # 歌曲列表与筛选工作台
        └── SongEditorView.vue    # 新增自制曲与曲目编辑页
tests/
├── itemUtils.test.mjs            # 道具辅助函数与校验/409 解析单元测试
├── memberEditor.test.mjs         # 数值校验、预览和草稿隔离测试
├── members.test.mjs              # 社员检索、分类、合卡与等级数据回归测试
└── rotationUtils.test.mjs        # B-Side 轮换日期与周期单元测试
```

---

## 4. 本地开发指南

### 4.1 安装依赖

```bash
npm install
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

### 4.4 对接的歌曲管理与资源同步接口

前端 `src/api/songs.ts` 对接 Admin API 的以下鉴权接口（变更请求自动附带 `X-Requested-With: XMLHttpRequest`）：

- **静态资源同步**：`GET /api/v1/assets/sync-status`、`POST /api/v1/assets/sync-now`
- **曲目与谱面**：`GET /api/v1/songs`、`POST /api/v1/songs`、`GET /api/v1/songs/{track_id}`、`PUT /api/v1/songs/{track_id}`、`PATCH /api/v1/songs/{track_id}/status`、`DELETE /api/v1/songs/{track_id}`、`GET /api/v1/songs/{track_id}/charts/{filename}`
- **校验、模板、资源预览与轮换**：`POST /api/v1/songs/validate-beatmap`、`GET /api/v1/songs/reward-templates`、`GET /api/v1/songs/preview-asset`、`GET /api/v1/songs/rotations`、`PUT /api/v1/songs/rotations`
- **道具目录管理（`src/api/items.ts`）**：`GET /api/v1/items`、`GET /api/v1/items/{kind}/{item_id}`、`POST /api/v1/items/{kind}`、`PUT /api/v1/items/{kind}/{item_id}`、`PATCH /api/v1/items/{kind}/{item_id}/archive`、`POST /api/v1/items/{kind}/{item_id}/restore`、`DELETE /api/v1/items/{kind}/{item_id}`、`GET /api/v1/items/assets/{path}`

### 4.5 社员图鉴数据维护

`src/members/catalog-59.4.json` 是随构建发布的公开游戏主数据快照，约 4 MB，进入社员页后单独请求。图鉴原值只读，编辑器在独立副本中预览草稿。请勿在静态资源中加入玩家信息或凭据。头像、卡面与合卡由浏览器从 [LLSIF Card Search](https://card.ganbaru.by/) 加载，图片不可用时仍可查阅数值。

仓库已包含构建所需的数据。若需从核验过的 59.4 社员管理样例重新导入，可执行以下命令。导入脚本仅读取 HTML 内嵌的 JSON，排除图片缓存。更新版本时需同步核对脚本、页面的版本与数量校验，以及测试中的主数据摘要。

```bash
node scripts/import-member-catalog.mjs "路径/NPPS4-社员管理交互样例.html"
npm test
```

---

## 5. 生产环境部署指南

1. **构建静态资源**：
   ```bash
   npm run build
   ```
   构建产物位于 `dist/` 目录。

2. **配置 Nginx 反向代理（推荐同源 + HTTPS）**：
   将静态资源与 `/api/` 统一托管在同一域名下，可避免跨域配置，并支持 `History` 路由回退：

   ```nginx
   server {
       listen 443 ssl http2;
       server_name admin.example.com;

       ssl_certificate     /path/to/fullchain.pem;
       ssl_certificate_key /path/to/privkey.pem;

       root /path/to/web-management/dist;
       index index.html;

       location / {
           try_files $uri $uri/ /index.html;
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

登录后打开「活动配置」（路由 /events，部署在 /admin/ 下时为 /admin/events）。页面从 Admin API 获取已安装的曲库、道具和共享配置，使用社员管理图鉴选卡。六种玩法的日服奖励可按场景预览和复制，也可按类别导入 Excel 或 CSV。

- 「保存草稿」将当前活动和原始素材保存在该浏览器的 IndexedDB 中，每个仓库目标保留一份草稿。
- 「保存模板」通过 PUT /api/v1/events/templates 更新共享模板。重新打开活动时可以看到应用过的模板版本。模板更新不会自动改变已有活动的奖励。
- 确认仓库、分支和素材公开范围后，通过 PUT /api/v1/events 提交。新建时一并提交两张 1380 × 640 PNG 成品，修改时只上传更换的图片。提交不会启动排期或发放奖励。
- 目标仓库与路径由服务端决定。服务端未设置写入凭据时仍可查看公开配置和保存本机草稿。
- 可从「仓库活动」重新打开配置。若收到 409，保留本机草稿或记下模板修改，刷新后对照仓库版本处理。不要用旧草稿覆盖其他管理员的新版本。
- 在时间设置中指定预告提前量和玩法规则。高级设置使用 JSON。CF 每轮填写曲目 ID 列表，空列表使用该难度的全部可用曲目。显示名称对应多个奖品时，在玩法规则中填写实际奖励，如 `u50`、`general:3` 或 `recovery:1`。
- 在「仓库活动」查看发布预览、排期校验和版本信息。确认发布后刷新部署状态。保存版本与生效版本分别显示，只有部署检查通过的版本才可视为已上线。
- 预告前可撤回，预告后锁定玩法、奖励和曲池。进行中可延长时间或紧急终止。终止保留结算宽限和领奖截止时间。关闭后可归档，仅从未发布的活动可删除。散步拉力赛暂不开放发布。
