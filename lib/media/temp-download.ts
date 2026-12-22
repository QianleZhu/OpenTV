import { createWriteStream } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { pipeline } from "node:stream/promises"

// 远程素材按磁盘写入速度下载，失败时不留下半个文件。
export async function downloadToTemp(url: string, signal?: AbortSignal) {
  const dir = await mkdtemp(path.join(tmpdir(), "opentv-"))
  const filePath = path.join(dir, "media")
  const cleanup = () => rm(dir, { recursive: true, force: true })
  try {
    const res = await fetch(url, { signal, cache: "no-store" })
    if (!res.ok || !res.body) {
      await res.body?.cancel()
      throw new Error("素材下载失败(HTTP " + res.status + ")")
    }
    await pipeline(res.body as import("node:stream/web").ReadableStream<Uint8Array>, createWriteStream(filePath), { signal })
    return { path: filePath, cleanup }
  } catch (error) {
    await cleanup()
    throw error
  }
}
