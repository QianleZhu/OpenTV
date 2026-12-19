import { afterEach, expect, it, vi } from "vitest"
import { flushStoryboards, storyboardEpoch, storyboardStatus, writeStoryboard } from "./storyboard-writes"

afterEach(() => vi.unstubAllGlobals())

it("合并提示词，等待在途写入后再提交新编辑，旧轮询失效", async () => {
  const epoch = storyboardEpoch("p", "n")
  let finish!: () => void
  const send = vi.fn().mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve(new Response())
  })).mockResolvedValue(new Response())
  vi.stubGlobal("fetch", send)
  await writeStoryboard("p", "n", { shotId: "1", shot: { imagePrompt: "日" } }, "shot")
  await writeStoryboard("p", "n", { shotId: "1", shot: { imagePrompt: "夜" } }, "shot")
  const first = flushStoryboards("p", "n")
  await writeStoryboard("p", "n", { assetId: "2", asset: { imageUrl: "url" } }, "asset")
  expect(send).toHaveBeenCalledTimes(1)
  expect(JSON.parse(send.mock.calls[0][1].body).shot.imagePrompt).toBe("夜")
  expect(storyboardEpoch("p", "n")).toBeNull()
  finish()
  await first
  expect(send).toHaveBeenCalledTimes(2)
  expect(storyboardEpoch("p", "n")).not.toBe(epoch)
})

it("分镜写入失败拒绝生成前的等待，保留改动供重试", async () => {
  const send = vi.fn().mockResolvedValueOnce(new Response(null, { status: 500 })).mockResolvedValue(new Response())
  vi.stubGlobal("fetch", send)
  await writeStoryboard("b", "n", { shotId: "1", shot: { videoPrompt: "推镜" } }, "shot")
  await expect(flushStoryboards("b")).rejects.toThrow()
  expect(storyboardStatus("b")).toBe("failed")
  await flushStoryboards("b")
  expect(send.mock.calls[1][1].body).toBe(send.mock.calls[0][1].body)
  expect(storyboardStatus("b")).toBe("saved")
})
