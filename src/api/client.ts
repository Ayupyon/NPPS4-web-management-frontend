export class ApiError extends Error {
  status: number
  retryAfter: number | null
  /** Raw `detail` string from the server error body (may be JSON for 422). */
  detail: string
  /** Parsed JSON body from the server error response, if available. */
  body: unknown
  constructor(message: string, status: number, retryAfter: number | null = null, detail = '', body: unknown = null) {
    super(message)
    this.status = status
    this.retryAfter = retryAfter
    this.detail = detail
    this.body = body
  }
}

type UnauthorizedHandler = () => void
let onUnauthorized: UnauthorizedHandler | null = null
export function setUnauthorizedHandler(h: UnauthorizedHandler) {
  onUnauthorized = h
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const mutationListeners = new Set<() => void>()
export function subscribeMutations(listener: () => void) {
  mutationListeners.add(listener)
  return () => { mutationListeners.delete(listener) }
}
function notifyMutation(path: string, method: string) {
  if (MUTATING.has(method) && !path.startsWith('/api/v1/auth/') && !path.endsWith('/validate-beatmap')) {
    for (const listener of mutationListeners) listener()
  }
}

function friendly(status: number, detail: string, retryAfter: number | null, path = ''): string {
  // Catalog endpoints use 503 for unavailable local data.
  if (
    status === 503 &&
    ['/api/v1/songs', '/api/v1/items', '/api/v1/overlays', '/api/v1/members', '/api/v1/events'].some(prefix => path.startsWith(prefix))
  ) {
    return detail || '服务暂不可用，请检查本地数据'
  }
  if (status === 429) return `登录尝试过多，请${retryAfter ? ` ${retryAfter} 秒后` : '稍后'}再试`
  if (status === 503) return '服务端尚未配置管理员密码（请运行 scripts/set_admin_password.py）'
  if (status === 401) return detail === 'Invalid password' ? '密码错误' : '未登录或会话已过期'
  return detail || `请求失败 (${status})`
}

export async function request<T>(
  path: string,
  opts: {
    method?: string; body?: unknown; skipAuthRedirect?: boolean; rawValidator?: (rawText: string) => void
    /** Cancels a superseded query. The abort error is rethrown unchanged. */
    signal?: AbortSignal
  } = {},
): Promise<T> {
  const method = (opts.method ?? 'GET').toUpperCase()
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (MUTATING.has(method)) headers['X-Requested-With'] = 'XMLHttpRequest'
  let body: string | undefined
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(opts.body)
  }
  let resp: Response
  try {
    resp = await fetch(path, { method, headers, body, credentials: 'include', signal: opts.signal })
  } catch (error) {
    if (opts.signal?.aborted) throw error
    notifyMutation(path, method)
    throw new ApiError('无法连接到管理 API，请确认服务已启动', 0)
  }
  notifyMutation(path, method)
  if (!resp.ok) {
    let detail = ''
    let bodyJson: unknown = null
    try {
      const j = await resp.json()
      bodyJson = j
      detail = typeof j.detail === 'string' ? j.detail : j.detail !== undefined ? JSON.stringify(j.detail) : ''
    } catch {
      /* ignore */
    }
    const ra = resp.headers.get('Retry-After')
    const retryAfter = ra ? Number(ra) || null : null
    if (resp.status === 401 && !opts.skipAuthRedirect && onUnauthorized) onUnauthorized()
    throw new ApiError(friendly(resp.status, detail, retryAfter, path), resp.status, retryAfter, detail, bodyJson)
  }
  if (opts.rawValidator) {
    const rawText = await resp.text()
    opts.rawValidator(rawText)
    return JSON.parse(rawText) as T
  }
  return (await resp.json()) as T
}

export async function downloadCsv(path: string, fallbackName: string): Promise<void> {
  let resp: Response
  try {
    resp = await fetch(path, { credentials: 'include' })
  } catch {
    throw new ApiError('无法连接到管理 API，请确认服务已启动', 0)
  }
  if (!resp.ok) {
    let detail = ''
    try {
      const j = await resp.json()
      detail = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail ?? '')
    } catch {
      /* ignore */
    }
    if (resp.status === 401 && onUnauthorized) onUnauthorized()
    throw new ApiError(friendly(resp.status, detail, null, path), resp.status, null, detail)
  }
  const blob = await resp.blob()
  const cd = resp.headers.get('Content-Disposition') ?? ''
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd)
  const plain = /filename="?([^";]+)"?/i.exec(cd)
  let name = fallbackName
  try {
    if (star) name = decodeURIComponent(star[1])
    else if (plain) name = plain[1]
  } catch {
    name = plain ? plain[1] : fallbackName
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function buildQuery(params: Record<string, string | number | undefined | null>): string {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') q.set(k, String(v))
  }
  const s = q.toString()
  return s ? `?${s}` : ''
}
