export interface McappxAddition {
  /** MCAPPX v2 JSON 数据源地址，默认 https://data.mcappx.com/v2/bedrock.json */
  api_url?: string
  /** 仅显示可下载（含 MetaData）的版本，默认 true */
  only_downloadable?: boolean
  /** 构建类型过滤：all | GDK | UWP，默认 all */
  build_type?: "all" | "GDK" | "UWP"
  /** 内存缓存时间（秒），默认 600 */
  cache_ttl?: number
  /** 自定义 User-Agent */
  user_agent?: string
}

export interface McappxVariation {
  Arch?: string
  ArchivalStatus?: number
  OSbuild?: string
  MetaData?: string[]
  MD5?: string
}

export interface McappxVersionEntry {
  Type: string // Release | Preview | Beta
  BuildType: string // GDK | UWP
  ID?: string
  Date?: string
  Variations?: McappxVariation[]
}

export interface McappxDataset {
  CreationTime?: string
  "From_mcappx.com": Record<string, McappxVersionEntry>
}

export interface McappxFileSpec {
  name: string
  version: string
  type: string
  buildType: string
  arch: string
  date: string
  md5?: string
  /** GDK 为直接下载 URL，UWP 为 Microsoft Store UpdateId (UUID) */
  metaValue: string
  isDirectUrl: boolean
}
