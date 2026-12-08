export interface MslMcAddition {
  /** MSL API V4 端点地址，默认 https://api.mslmc.cn/v4 */
  api_url?: string
  /** 目录视图模式：category（按分类展示）或 flat（平铺服务端列表），默认 category */
  view_mode?: "category" | "flat"
  /** 目录列表缓存时间（秒），默认 600 */
  cache_ttl?: number
  /** 下载链接缓存时间（秒，防触发 30次/小时 限流），默认 1800 */
  download_cache_ttl?: number
  /** 自定义 User-Agent（MSL 要求包含应用名称） */
  user_agent?: string
}

export interface MslApiEnvelope<T> {
  code: number
  message?: string
  data: T
}

export type MslMirrorCategories = Record<string, string[]>

export interface MslServerDetail {
  description?: string
  versions: string[]
}

export interface MslDownloadInfo {
  url: string
  sha256?: string
}
