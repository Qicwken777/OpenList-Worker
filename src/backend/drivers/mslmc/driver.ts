// MSL 服务端镜像源 (https://www.mslmc.cn/docs/msl/msl-mirrors/) storage driver
// 本服务由MSL开服器提供 (https://www.mslmc.cn)
import {
  StorageDriver,
  FileItem,
  calcFileType,
} from "../../internal/driver/base"
import { MslMcAddition } from "./types"
import {
  normalizeMslMcAddition,
  fetchMslMirrors,
  fetchMslServerVersions,
  fetchMslDownloadInfo,
  formatMslVersionFileName,
  parseVersionFromFileName,
} from "./util"

function splitSegments(physicalPath: string): string[] {
  return String(physicalPath || "")
    .split("/")
    .filter(Boolean)
    .map((s) => {
      try {
        return decodeURIComponent(s)
      } catch {
        return s
      }
    })
}

export class MslMcDriver implements StorageDriver {
  private addition: Required<MslMcAddition>

  constructor(addition: MslMcAddition = {}) {
    this.addition = normalizeMslMcAddition(addition)
  }

  async init(): Promise<void> {}

  private isFlat(): boolean {
    return this.addition.view_mode === "flat"
  }

  async list(_virtualPath: string, physicalPath: string): Promise<FileItem[]> {
    const segs = splitSegments(physicalPath)
    const nowIso = new Date().toISOString()

    if (this.isFlat()) {
      // 平铺模式：/ -> 服务端目录；/<server> -> 版本文件
      if (segs.length === 0) {
        const categories = await fetchMslMirrors(this.addition)
        const allServers = Array.from(new Set(Object.values(categories).flat()))
        return allServers.map((server) => ({
          name: server,
          size: 0,
          is_dir: true,
          modified: nowIso,
          sign: "",
          type: 1,
        }))
      }
      if (segs.length === 1) {
        const server = segs[0]
        const detail = await fetchMslServerVersions(this.addition, server)
        return detail.versions.map((ver) => {
          const name = formatMslVersionFileName(server, ver)
          return {
            name,
            size: 0,
            is_dir: false,
            modified: nowIso,
            sign: "",
            type: calcFileType(name, false),
          }
        })
      }
      return []
    }

    // 分类模式：/ -> 分类目录；/<category> -> 服务端目录；/<category>/<server> -> 版本文件
    const categories = await fetchMslMirrors(this.addition)

    if (segs.length === 0) {
      return Object.keys(categories).map((cat) => ({
        name: cat,
        size: 0,
        is_dir: true,
        modified: nowIso,
        sign: "",
        type: 1,
      }))
    }

    if (segs.length === 1) {
      const cat = segs[0]
      const servers = categories[cat]
      if (!servers) {
        throw new Error(`[MSL] 未找到服务端分类: ${cat}`)
      }
      return servers.map((server) => ({
        name: server,
        size: 0,
        is_dir: true,
        modified: nowIso,
        sign: "",
        type: 1,
      }))
    }

    if (segs.length === 2) {
      const [cat, server] = segs
      const servers = categories[cat]
      if (!servers || !servers.includes(server)) {
        throw new Error(`[MSL] 未找到服务端: ${cat}/${server}`)
      }
      const detail = await fetchMslServerVersions(this.addition, server)
      return detail.versions.map((ver) => {
        const name = formatMslVersionFileName(server, ver)
        return {
          name,
          size: 0,
          is_dir: false,
          modified: nowIso,
          sign: "",
          type: calcFileType(name, false),
        }
      })
    }

    return []
  }

  async get(_virtualPath: string, physicalPath: string): Promise<FileItem> {
    const segs = splitSegments(physicalPath)
    const nowIso = new Date().toISOString()

    if (segs.length === 0) {
      return {
        name: "mslmc",
        size: 0,
        is_dir: true,
        modified: nowIso,
        sign: "",
        type: 1,
      }
    }

    let server = ""
    let fileName = ""

    if (this.isFlat()) {
      if (segs.length === 1) {
        return {
          name: segs[0],
          size: 0,
          is_dir: true,
          modified: nowIso,
          sign: "",
          type: 1,
        }
      }
      server = segs[0]
      fileName = segs[1]
    } else {
      if (segs.length === 1 || segs.length === 2) {
        return {
          name: segs[segs.length - 1],
          size: 0,
          is_dir: true,
          modified: nowIso,
          sign: "",
          type: 1,
        }
      }
      server = segs[1]
      fileName = segs[2]
    }

    const detail = await fetchMslServerVersions(this.addition, server)
    const version = parseVersionFromFileName(server, fileName, detail.versions)
    if (!version) {
      throw new Error(`[MSL] 未找到服务端版本文件: ${server}/${fileName}`)
    }

    const dl = await fetchMslDownloadInfo(this.addition, server, version)
    return {
      name: fileName,
      size: 0,
      is_dir: false,
      modified: nowIso,
      sign: "",
      type: calcFileType(fileName, false),
      raw_url: dl.url,
      hash: dl.sha256,
      hashes: dl.sha256 ? { sha256: dl.sha256 } : undefined,
    }
  }

  async mkdir(): Promise<void> {
    throw new Error("[MSL] 镜像源驱动仅支持只读浏览与下载")
  }
  async rename(): Promise<void> {
    throw new Error("[MSL] 镜像源驱动仅支持只读浏览与下载")
  }
  async remove(): Promise<void> {
    throw new Error("[MSL] 镜像源驱动仅支持只读浏览与下载")
  }
  async move(): Promise<void> {
    throw new Error("[MSL] 镜像源驱动仅支持只读浏览与下载")
  }
  async copy(): Promise<void> {
    throw new Error("[MSL] 镜像源驱动仅支持只读浏览与下载")
  }
  async put(): Promise<void> {
    throw new Error("[MSL] 镜像源驱动仅支持只读浏览与下载")
  }
}
