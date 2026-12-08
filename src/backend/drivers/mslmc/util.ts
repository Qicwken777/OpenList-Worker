/**
 * MSL 服务端镜像源 API V4 客户端 (https://www.mslmc.cn/docs/msl/msl-mirrors/)
 * 本服务由MSL开服器提供 (https://www.mslmc.cn)
 */
import {
  MslApiEnvelope,
  MslDownloadInfo,
  MslMcAddition,
  MslMirrorCategories,
  MslServerDetail,
} from "./types"

export const DEFAULT_MSL_API_URL = "https://api.mslmc.cn/v4"
const DEFAULT_MSL_UA = "OpenList-Worker/4.2.3 (https://www.mslmc.cn)"

interface CacheEntry<T> {
  fetchedAt: number
  value: T
}

const mirrorsCache = new Map<string, CacheEntry<MslMirrorCategories>>()
const serverVersionsCache = new Map<string, CacheEntry<MslServerDetail>>()
const downloadUrlCache = new Map<string, CacheEntry<MslDownloadInfo>>()

export function normalizeMslMcAddition(a: any): Required<MslMcAddition> {
  const norm = a || {}
  const ttl = Number(norm.cache_ttl)
  const dlTtl = Number(norm.download_cache_ttl)
  return {
    api_url: String(norm.api_url || DEFAULT_MSL_API_URL)
      .trim()
      .replace(/\/+$/, ""),
    view_mode: norm.view_mode === "flat" ? "flat" : "category",
    cache_ttl: Number.isFinite(ttl) && ttl > 0 ? ttl : 600,
    download_cache_ttl: Number.isFinite(dlTtl) && dlTtl > 0 ? dlTtl : 1800,
    user_agent: String(norm.user_agent || DEFAULT_MSL_UA).trim(),
  }
}

async function mslFetchJson<T>(
  url: string,
  userAgent: string,
): Promise<MslApiEnvelope<T>> {
  const res = await fetch(url, {
    headers: {
      "User-Agent": userAgent,
      Accept: "application/json",
    },
  })
  if (res.status === 429) {
    throw new Error(
      "[MSL] 请求触发 MSL API 频率限制（下载接口限制 30 次/小时、60 次/天），请稍后重试",
    )
  }
  if (!res.ok) {
    throw new Error(`[MSL] 请求失败: HTTP ${res.status} (${url})`)
  }
  const json = (await res.json()) as MslApiEnvelope<T>
  if (!json || json.code !== 200) {
    throw new Error(
      `[MSL] API 返回错误 (code=${json?.code}): ${json?.message || "unknown error"}`,
    )
  }
  return json
}

export async function fetchMslMirrors(
  addition: Required<MslMcAddition>,
): Promise<MslMirrorCategories> {
  const now = Date.now()
  const cached = mirrorsCache.get(addition.api_url)
  if (cached && now - cached.fetchedAt < addition.cache_ttl * 1000) {
    return cached.value
  }

  const resp = await mslFetchJson<MslMirrorCategories>(
    `${addition.api_url}/mirrors`,
    addition.user_agent,
  )
  const data = resp.data || {}
  mirrorsCache.set(addition.api_url, { fetchedAt: now, value: data })
  return data
}

export async function fetchMslServerVersions(
  addition: Required<MslMcAddition>,
  server: string,
): Promise<MslServerDetail> {
  const cacheKey = `${addition.api_url}::${server}`
  const now = Date.now()
  const cached = serverVersionsCache.get(cacheKey)
  if (cached && now - cached.fetchedAt < addition.cache_ttl * 1000) {
    return cached.value
  }

  const resp = await mslFetchJson<MslServerDetail>(
    `${addition.api_url}/mirrors/${encodeURIComponent(server)}`,
    addition.user_agent,
  )
  const detail: MslServerDetail = {
    description: resp.data?.description || "",
    versions: Array.isArray(resp.data?.versions) ? resp.data.versions : [],
  }
  serverVersionsCache.set(cacheKey, { fetchedAt: now, value: detail })
  return detail
}

export async function fetchMslDownloadInfo(
  addition: Required<MslMcAddition>,
  server: string,
  version: string,
): Promise<MslDownloadInfo> {
  const cacheKey = `${addition.api_url}::${server}::${version}`
  const now = Date.now()
  const cached = downloadUrlCache.get(cacheKey)
  if (cached && now - cached.fetchedAt < addition.download_cache_ttl * 1000) {
    return cached.value
  }

  const resp = await mslFetchJson<MslDownloadInfo>(
    `${addition.api_url}/download/server/${encodeURIComponent(server)}/${encodeURIComponent(version)}`,
    addition.user_agent,
  )
  if (!resp.data?.url) {
    throw new Error(`[MSL] 未获取到 ${server}/${version} 的下载地址`)
  }
  const info: MslDownloadInfo = {
    url: resp.data.url,
    sha256: resp.data.sha256 || undefined,
  }
  downloadUrlCache.set(cacheKey, { fetchedAt: now, value: info })
  return info
}

/** 根据服务端名与版本号生成展示文件名（不请求下载接口，避免消耗限流配额） */
export function formatMslVersionFileName(
  server: string,
  version: string,
): string {
  const ext = server === "bedrock-server" ? "zip" : "jar"
  return `${server}-${version}.${ext}`
}

/** 从展示文件名反解出版本号 */
export function parseVersionFromFileName(
  server: string,
  fileName: string,
  versions: string[],
): string | null {
  for (const ver of versions) {
    if (formatMslVersionFileName(server, ver) === fileName || ver === fileName) {
      return ver
    }
  }
  return null
}
