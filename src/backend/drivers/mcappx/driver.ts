// MCAPPX (https://www.mcappx.com) storage driver
// Data provided by mcappx.com (https://data.mcappx.com/v2/bedrock.json)
import {
  StorageDriver,
  FileItem,
  calcFileType,
} from "../../internal/driver/base"
import { McappxAddition, McappxVersionEntry } from "./types"
import {
  normalizeMcappxAddition,
  fetchMcappxDataset,
  buildVersionFiles,
  resolveMicrosoftStoreUrl,
} from "./util"

const KNOWN_TYPES = ["Release", "Preview", "Beta"]

function toIsoDate(dateStr?: string): string {
  if (!dateStr) return new Date().toISOString()
  const d = new Date(dateStr)
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString()
}

export class McappxDriver implements StorageDriver {
  private addition: Required<McappxAddition>

  constructor(addition: McappxAddition = {}) {
    this.addition = normalizeMcappxAddition(addition)
  }

  async init(): Promise<void> {}

  private filterEntries(
    entries: Record<string, McappxVersionEntry>,
  ): Array<[string, McappxVersionEntry]> {
    return Object.entries(entries).filter(([ver, info]) => {
      if (!info) return false
      if (
        this.addition.build_type !== "all" &&
        info.BuildType !== this.addition.build_type
      ) {
        return false
      }
      if (this.addition.only_downloadable) {
        return buildVersionFiles(ver, info).length > 0
      }
      return true
    })
  }

  async list(_virtualPath: string, physicalPath: string): Promise<FileItem[]> {
    const dataset = await fetchMcappxDataset(this.addition)
    const entries = this.filterEntries(dataset["From_mcappx.com"])
    const segs = String(physicalPath || "")
      .split("/")
      .filter(Boolean)
      .map((s) => {
        try {
          return decodeURIComponent(s)
        } catch {
          return s
        }
      })

    const createdAt = toIsoDate(dataset.CreationTime)

    // 根目录：按 Release / Preview / Beta 分类
    if (segs.length === 0) {
      const availableTypes = new Set(entries.map(([, e]) => e.Type || "Release"))
      const ordered = [
        ...KNOWN_TYPES.filter((t) => availableTypes.has(t)),
        ...Array.from(availableTypes).filter((t) => !KNOWN_TYPES.includes(t)),
      ]
      return ordered.map((t) => ({
        name: t,
        size: 0,
        is_dir: true,
        modified: createdAt,
        sign: "",
        type: 1,
      }))
    }

    // /<Type>：列出该分类下所有版本目录（按发布日期倒序）
    if (segs.length === 1) {
      const targetType = segs[0]
      const matched = entries
        .filter(([, e]) => (e.Type || "Release") === targetType)
        .sort((a, b) => {
          const da = a[1].Date || ""
          const db = b[1].Date || ""
          if (da !== db) return db.localeCompare(da)
          return b[0].localeCompare(a[0], undefined, { numeric: true })
        })

      return matched.map(([ver, info]) => ({
        name: ver,
        size: 0,
        is_dir: true,
        modified: toIsoDate(info.Date),
        sign: "",
        type: 1,
      }))
    }

    // /<Type>/<Version>：列出该版本下的安装包文件
    if (segs.length === 2) {
      const [targetType, version] = segs
      const found = entries.find(
        ([ver, e]) =>
          ver === version && (e.Type || "Release") === targetType,
      )
      if (!found) {
        throw new Error(`[MCAPPX] 未找到版本: ${targetType}/${version}`)
      }
      const files = buildVersionFiles(found[0], found[1])
      return files.map((f) => ({
        name: f.name,
        size: 0,
        is_dir: false,
        modified: toIsoDate(f.date),
        sign: "",
        type: calcFileType(f.name, false),
        hash: f.md5,
        hashes: f.md5 ? { md5: f.md5 } : undefined,
      }))
    }

    return []
  }

  async get(_virtualPath: string, physicalPath: string): Promise<FileItem> {
    const dataset = await fetchMcappxDataset(this.addition)
    const entries = this.filterEntries(dataset["From_mcappx.com"])
    const segs = String(physicalPath || "")
      .split("/")
      .filter(Boolean)
      .map((s) => {
        try {
          return decodeURIComponent(s)
        } catch {
          return s
        }
      })

    if (segs.length === 0) {
      return {
        name: "mcappx",
        size: 0,
        is_dir: true,
        modified: toIsoDate(dataset.CreationTime),
        sign: "",
        type: 1,
      }
    }

    if (segs.length === 1) {
      return {
        name: segs[0],
        size: 0,
        is_dir: true,
        modified: toIsoDate(dataset.CreationTime),
        sign: "",
        type: 1,
      }
    }

    if (segs.length === 2) {
      const [targetType, version] = segs
      const found = entries.find(
        ([ver, e]) =>
          ver === version && (e.Type || "Release") === targetType,
      )
      if (!found) {
        throw new Error(`[MCAPPX] 未找到版本: ${targetType}/${version}`)
      }
      return {
        name: version,
        size: 0,
        is_dir: true,
        modified: toIsoDate(found[1].Date),
        sign: "",
        type: 1,
      }
    }

    const [targetType, version, fileName] = segs
    const found = entries.find(
      ([ver, e]) => ver === version && (e.Type || "Release") === targetType,
    )
    if (!found) {
      throw new Error(`[MCAPPX] 未找到版本: ${targetType}/${version}`)
    }
    const files = buildVersionFiles(found[0], found[1])
    const file = files.find((f) => f.name === fileName)
    if (!file) {
      throw new Error(`[MCAPPX] 未找到文件: ${fileName}`)
    }

    const rawUrl = file.isDirectUrl
      ? file.metaValue
      : await resolveMicrosoftStoreUrl(file.metaValue, this.addition.user_agent)

    return {
      name: file.name,
      size: 0,
      is_dir: false,
      modified: toIsoDate(file.date),
      sign: "",
      type: calcFileType(file.name, false),
      raw_url: rawUrl,
      hash: file.md5,
      hashes: file.md5 ? { md5: file.md5 } : undefined,
    }
  }

  async mkdir(): Promise<void> {
    throw new Error("[MCAPPX] 版本库驱动仅支持只读浏览与下载")
  }
  async rename(): Promise<void> {
    throw new Error("[MCAPPX] 版本库驱动仅支持只读浏览与下载")
  }
  async remove(): Promise<void> {
    throw new Error("[MCAPPX] 版本库驱动仅支持只读浏览与下载")
  }
  async move(): Promise<void> {
    throw new Error("[MCAPPX] 版本库驱动仅支持只读浏览与下载")
  }
  async copy(): Promise<void> {
    throw new Error("[MCAPPX] 版本库驱动仅支持只读浏览与下载")
  }
  async put(): Promise<void> {
    throw new Error("[MCAPPX] 版本库驱动仅支持只读浏览与下载")
  }
}
