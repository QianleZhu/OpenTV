import { expect, it, vi } from "vitest"
import JSZip from "jszip"
import { exportZip } from "./export-zip"

// 用独立解压器验证跨块写入、失败跳过和慢读时的下载顺序。
it("逐份导出素材，下载失败时保留后续文件和缺失清单", async () => {
  const bytes = Buffer.alloc(300000, 42)
  const fetcher = vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(new Response(bytes))
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(new Response("last"))
  try {
    const assets = ["01", "02", "03"].map((name) => ({ name: "images/" + name, label: name, url: name }))
    const stream = exportZip(assets, { "台词.txt": "你好" }, [], new AbortController().signal)
    const reader = stream.getReader()
    const first = await reader.read()
    expect(fetcher).toHaveBeenCalledTimes(1)
    const chunks = [first.value!]
    while (true) {
      const next = await reader.read()
      if (next.done) break
      chunks.push(next.value)
    }
    const zip = await JSZip.loadAsync(Buffer.concat(chunks))
    expect(Object.keys(zip.files)).toEqual(["images/01", "images/03", "台词.txt", "注意.txt"])
    expect((await zip.file("images/01")!.async("nodebuffer")).equals(bytes)).toBe(true)
    expect(await zip.file("注意.txt")!.async("string")).toContain("02下载失败")
  } finally {
    fetcher.mockRestore()
  }
})
