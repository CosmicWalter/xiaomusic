export type Track = { name: string; url?: string; tags?: { title?: string; artist?: string; album?: string; picture?: string } }
export type Speaker = { did: string; name: string; alias?: string }
export type Settings = {
  devices: Record<string, Speaker>; mi_did: string; account?: string; enable_pull_ask: boolean;
  verbose: boolean; music_path: string; download_path: string
}
export type Playing = { cur_music: string; cur_playlist: string; is_playing: boolean; offset: number; duration: number }
export type OnlineTrack = { title?: string; name?: string; artist?: string; album?: string; artwork?: string; id?: string }
export type PlaylistMap = Record<string, string[]>

export function query(path: string, params: Record<string, string>) {
  return path + '?' + new URLSearchParams(params)
}

export async function request<T>(path: string, data?: unknown, method?: string): Promise<T> {
  const json = data !== undefined && !(data instanceof FormData)
  const response = await fetch(path, {
    method: method ?? (data === undefined ? 'GET' : 'POST'),
    headers: json ? { 'Content-Type': 'application/json' } : undefined,
    body: json ? JSON.stringify(data) : data as FormData | undefined,
    cache: 'no-store',
  })
  if (response.status === 401) throw new Error('请重新登录 XiaoMusic 管理页面')
  if (!response.ok) throw new Error('请求失败（HTTP ' + response.status + '）')
  const payload = await response.json()
  if (payload?.success === false || payload?.ret === false || (typeof payload?.ret === 'string' && payload.ret !== 'OK')) {
    throw new Error(payload.error || payload.message || payload.ret || '操作失败')
  }
  return payload as T
}

export function mediaUrl(value?: string) {
  if (!value) return ''
  try {
    const url = new URL(value, location.origin)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    if (url.pathname.startsWith('/music/') || url.pathname.startsWith('/picture/')) {
      return url.pathname + url.search
    }
    return url.href
  } catch {
    return ''
  }
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : '操作失败，请重试'
}

export function clock(seconds: number) {
  const value = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  return Math.floor(value / 60) + ':' + String(value % 60).padStart(2, '0')
}
