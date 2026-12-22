import { createReadStream } from "node:fs"
import { Zip, ZipPassThrough, strToU8 } from "fflate"
import { downloadToTemp } from "./temp-download"

export type ZipAsset = { name: string; url: string; label: string }

// 每次暂存一份素材，下载完整才写 ZIP，避免断流留下损坏的条目。
async function* archive(assets: ZipAsset[], notes: Record<string, string>, missing: string[], signal: AbortSignal) {
  const chunks: Uint8Array[] = []
  const zip = new Zip((error, chunk) => {
    if (error) throw error
    chunks.push(chunk)
  })
  for (const asset of assets) {
    signal.throwIfAborted()
    let temp
    try {
      temp = await downloadToTemp(asset.url, signal)
    } catch (error) {
      signal.throwIfAborted()
      missing.push(asset.label + "下载失败:" + (error instanceof Error ? error.message : error))
      continue
    }
    try {
      const entry = new ZipPassThrough(asset.name)
      zip.add(entry)
      // 等浏览器消费完再读下一块，慢下载也不会积压整个包。
      for await (const chunk of createReadStream(temp.path, { signal })) {
        entry.push(chunk)
        yield* chunks.splice(0)
      }
      entry.push(new Uint8Array(), true)
      yield* chunks.splice(0)
    } finally {
      await temp.cleanup()
    }
  }
  if (missing.length) {
    notes["注意.txt"] = "以下素材缺失,包里没有:\n" + missing.map((m) => "- " + m).join("\n") + "\n"
  }
  for (const [name, text] of Object.entries(notes)) {
    const entry = new ZipPassThrough(name)
    zip.add(entry)
    entry.push(strToU8(text), true)
    yield* chunks.splice(0)
  }
  zip.end()
  yield* chunks
}

// 取消下载时中止网络请求并清理当前临时文件。
export function exportZip(assets: ZipAsset[], notes: Record<string, string>, missing: string[], signal: AbortSignal) {
  const controller = new AbortController()
  const source = archive(assets, notes, missing, AbortSignal.any([signal, controller.signal]))
  return new ReadableStream<Uint8Array>({
    async pull(stream) {
      const next = await source.next()
      if (next.done) stream.close()
      else stream.enqueue(next.value)
    },
    async cancel() {
      controller.abort()
      await source.return(undefined)
    },
  })
}
