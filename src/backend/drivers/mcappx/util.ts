/**
 * MCAPPX (https://www.mcappx.com) Bedrock Edition version archive client.
 * Data source: https://data.mcappx.com/v2/bedrock.json (provided by mcappx.com).
 */
import {
  McappxAddition,
  McappxDataset,
  McappxFileSpec,
  McappxVersionEntry,
} from "./types"

export const DEFAULT_MCAPPX_API_URL = "https://data.mcappx.com/v2/bedrock.json"
const DEFAULT_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) OpenList-Worker/4.2.3 (mcappx.com)"

const FE3_SECURED_URL =
  "https://fe3.delivery.mp.microsoft.com/ClientWebService/client.asmx/secured"

/** In-memory dataset cache keyed by api_url */
const datasetCache = new Map<
  string,
  { fetchedAt: number; data: McappxDataset }
>()

export function normalizeMcappxAddition(a: any): Required<McappxAddition> {
  const norm = a || {}
  const buildType =
    norm.build_type === "GDK" || norm.build_type === "UWP"
      ? norm.build_type
      : "all"
  const onlyDownloadable =
    norm.only_downloadable === undefined
      ? true
      : norm.only_downloadable === true ||
        String(norm.only_downloadable).toLowerCase() === "true"
  const ttl = Number(norm.cache_ttl)
  return {
    api_url: String(norm.api_url || DEFAULT_MCAPPX_API_URL).trim(),
    only_downloadable: onlyDownloadable,
    build_type: buildType,
    cache_ttl: Number.isFinite(ttl) && ttl > 0 ? ttl : 600,
    user_agent: String(norm.user_agent || DEFAULT_UA).trim(),
  }
}

export async function fetchMcappxDataset(
  addition: Required<McappxAddition>,
): Promise<McappxDataset> {
  const now = Date.now()
  const cached = datasetCache.get(addition.api_url)
  if (cached && now - cached.fetchedAt < addition.cache_ttl * 1000) {
    return cached.data
  }

  const res = await fetch(addition.api_url, {
    headers: {
      "User-Agent": addition.user_agent,
      Accept: "application/json",
    },
  })
  if (!res.ok) {
    throw new Error(`[MCAPPX] 获取版本库失败: HTTP ${res.status}`)
  }
  const json = (await res.json()) as McappxDataset
  if (!json || typeof json["From_mcappx.com"] !== "object") {
    throw new Error("[MCAPPX] 返回数据格式无效，缺少 From_mcappx.com 字段")
  }
  datasetCache.set(addition.api_url, { fetchedAt: now, data: json })
  return json
}

function safeFileNameFromUrl(url: string): string {
  try {
    const u = new URL(url)
    const base = u.pathname.split("/").filter(Boolean).pop()
    if (base) return decodeURIComponent(base)
  } catch {}
  return ""
}

/**
 * 修正 MCAPPX JSON 中的 GDK 直链域名：
 * assets*.xboxlive.cn 节点（WS CDN）会对直连返回 403 Forbidden，
 * 替换为官方国际节点 http://assets*.xboxlive.com 可正常 200 下载。
 */
export function normalizeMcappxDownloadUrl(rawUrl: string): string {
  return rawUrl.replace(
    /^https?:\/\/(assets\d*)\.xboxlive\.cn\//i,
    "http://$1.xboxlive.com/",
  )
}

/**
 * 将某个版本条目的 Variations 展开为可展示/可下载的文件列表
 */
export function buildVersionFiles(
  version: string,
  entry: McappxVersionEntry,
): McappxFileSpec[] {
  const files: McappxFileSpec[] = []
  const usedNames = new Set<string>()
  const variations = Array.isArray(entry.Variations) ? entry.Variations : []

  for (const v of variations) {
    const metaList = Array.isArray(v.MetaData) ? v.MetaData : []
    const arch = v.Arch || "unknown"
    const buildType = entry.BuildType || "UWP"
    const md5 = v.MD5 ? String(v.MD5).trim().toLowerCase() : undefined

    metaList.forEach((metaValue, idx) => {
      const val = String(metaValue || "").trim()
      if (!val) return
      const isDirectUrl = /^https?:\/\//i.test(val)
      const normalizedVal = isDirectUrl ? normalizeMcappxDownloadUrl(val) : val

      let name = ""
      if (isDirectUrl) {
        name = safeFileNameFromUrl(normalizedVal)
      }
      if (!name) {
        const ext = buildType === "GDK" ? "msixvc" : "appx"
        const suffix = metaList.length > 1 ? `_${idx + 1}` : ""
        const typeTag = entry.Type && entry.Type !== "Release" ? `_${entry.Type}` : ""
        name = `Minecraft_${version}${typeTag}_${arch}_${buildType}${suffix}.${ext}`
      }

      if (usedNames.has(name)) {
        const dot = name.lastIndexOf(".")
        const stem = dot > 0 ? name.slice(0, dot) : name
        const ext = dot > 0 ? name.slice(dot) : ""
        let n = 2
        while (usedNames.has(`${stem}_${n}${ext}`)) n++
        name = `${stem}_${n}${ext}`
      }
      usedNames.add(name)

      files.push({
        name,
        version,
        type: entry.Type || "Release",
        buildType,
        arch,
        date: entry.Date || "",
        md5: md5 || undefined,
        metaValue: normalizedVal,
        isDirectUrl,
      })
    })
  }

  return files
}

/**
 * 通过 Microsoft Store FE3 GetExtendedUpdateInfo2 SOAP 接口将 UWP UpdateId 解析为临时直链
 */
export async function resolveMicrosoftStoreUrl(
  updateId: string,
  userAgent: string = DEFAULT_UA,
): Promise<string> {
  const now = new Date()
  const created = now.toISOString()
  const expires = new Date(now.getTime() + 5 * 60 * 1000).toISOString()
  const safeId = updateId.replace(/[^a-zA-Z0-9-]/g, "")

  const soapBody = `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:a="http://www.w3.org/2005/08/addressing" xmlns:s="http://www.w3.org/2003/05/soap-envelope">
  <s:Header>
    <a:Action s:mustUnderstand="1">http://www.microsoft.com/SoftwareDistribution/Server/ClientWebService/GetExtendedUpdateInfo2</a:Action>
    <a:MessageID>urn:uuid:${crypto.randomUUID()}</a:MessageID>
    <a:To s:mustUnderstand="1">${FE3_SECURED_URL}</a:To>
    <o:Security s:mustUnderstand="1" xmlns:o="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">
      <Timestamp xmlns="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd">
        <Created>${created}</Created>
        <Expires>${expires}</Expires>
      </Timestamp>
      <wuws:WindowsUpdateTicketsToken wsu:id="ClientMSA" xmlns:wsu="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd" xmlns:wuws="http://schemas.microsoft.com/msus/2014/10/WindowsUpdateAuthorization">
        <TicketType Name="MSA" Version="1.0" Policy="MBI_SSL">
          <user/>
        </TicketType>
      </wuws:WindowsUpdateTicketsToken>
    </o:Security>
  </s:Header>
  <s:Body>
    <GetExtendedUpdateInfo2 xmlns="http://www.microsoft.com/SoftwareDistribution/Server/ClientWebService">
      <updateIDs>
        <UpdateIdentity>
          <UpdateID>${safeId}</UpdateID>
          <RevisionNumber>1</RevisionNumber>
        </UpdateIdentity>
      </updateIDs>
      <infoTypes>
        <XmlUpdateFragmentType>FileUrl</XmlUpdateFragmentType>
      </infoTypes>
      <deviceAttributes>E:BranchReadinessLevel=CBB&amp;DchuNvidiaGrfxExists=1&amp;ProcessorIdentifier=Intel64%20Family%206%20Model%2063%20Stepping%202&amp;CurrentBranch=rs4_release&amp;DataVer_RS5=1942&amp;FlightRing=Retail&amp;AttrDataVer=57&amp;InstallLanguage=en-US&amp;DchuAmdGrfxExists=1&amp;OSUILocale=en-US&amp;InstallationType=Client&amp;FlightingBranchName=&amp;Version_RS5=10&amp;UpgEx_RS5=Green&amp;GStatus_RS5=2&amp;OSSkuId=48&amp;App=WU&amp;InstallDate=1529700913&amp;ProcessorManufacturer=GenuineIntel&amp;AppVer=10.0.17134.471&amp;OSArchitecture=AMD64&amp;UpdateManagementGroup=2&amp;IsDeviceRetailDemo=0&amp;HidOverGattReg=C%3A%5CWINDOWS%5CSystem32%5CDriverStore%5CFileRepository%5Chidbthle.inf_amd64_467f181075371c89%5CMicrosoft.Bluetooth.Profiles.HidOverGatt.dll&amp;IsFlightingEnabled=0&amp;TelemetryLevel=1&amp;DefaultUserRegion=244&amp;DeferFeatureUpdatePeriodInDays=365&amp;Bios=Unknown&amp;WuClientVer=10.0.17134.471&amp;PausedFeatureStatus=1&amp;Steam=URL%3Asteam%20protocol&amp;Free=8to16&amp;OSVersion=10.0.17134.472&amp;DeviceFamily=Windows.Desktop</deviceAttributes>
    </GetExtendedUpdateInfo2>
  </s:Body>
</s:Envelope>`

  const res = await fetch(FE3_SECURED_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/soap+xml; charset=utf-8",
      "User-Agent": userAgent,
    },
    body: soapBody,
  })
  if (!res.ok) {
    throw new Error(`[MCAPPX] Microsoft Store FE3 解析失败: HTTP ${res.status}`)
  }
  const xml = await res.text()
  const urls = Array.from(xml.matchAll(/<Url>(https?:\/\/[^<]+)<\/Url>/gi)).map(
    (m) => m[1].replace(/&amp;/g, "&"),
  )
  // 优先返回包含 tlu.dl.delivery.mp.microsoft.com 的主包直链
  const preferred =
    urls.find((u) => /tlu\.dl\.delivery\.mp\.microsoft\.com/i.test(u)) ||
    urls[0]
  if (!preferred) {
    throw new Error(
      `[MCAPPX] 未能从 Microsoft Store 获取该 UWP 版本的下载直链 (UpdateId=${safeId})`,
    )
  }
  return preferred
}
