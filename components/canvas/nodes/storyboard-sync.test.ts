// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { generateShotMedia, patchShotPrompt, useStoryboard } from "./storyboard-store"

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it("旧轮询不回滚提示词，分镜 PATCH 确认前不发生成请求", async () => {
  const old = { status: "running", shots: [{ id: "shot", imagePrompt: "白天" }], assets: [] }
  let poll!: (r: Response) => void
  let confirm!: (r: Response) => void
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json(old))
    .mockImplementationOnce(() => new Promise(resolve => { poll = resolve }))
    .mockImplementationOnce(() => new Promise(resolve => { confirm = resolve }))
    .mockResolvedValueOnce(Response.json({ frameUrl: "result.jpg" }))
  vi.stubGlobal("fetch", request)
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] })
  const { result } = renderHook(() => useStoryboard("sync", "script"))
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  expect(result.current.record?.shots[0].imagePrompt).toBe("白天")
  await act(async () => { await vi.advanceTimersByTimeAsync(12000) })
  act(() => patchShotPrompt("script", "shot", { imagePrompt: "雨夜" }))
  await act(async () => {
    poll(Response.json(old))
    await Promise.resolve()
  })
  expect(result.current.record?.shots[0].imagePrompt).toBe("雨夜")
  let generating!: Promise<void>
  act(() => { generating = generateShotMedia("script", "frame", "shot") })
  expect(request).toHaveBeenCalledTimes(3)
  expect(request.mock.calls[2][1].method).toBe("PATCH")
  await act(async () => {
    confirm(new Response())
    await generating
  })
  expect(request.mock.calls[3][0]).toContain("/storyboard/frame")
  expect(result.current.record?.shots[0].frameUrl).toBe("result.jpg")
})

it("分镜完成且没有生成任务时停止轮询", async () => {
  const done = {
    status: "done",
    story: "",
    instruction: null,
    model: null,
    stage: 3,
    shots: [],
    assets: [],
    error: null,
  }
  const request = vi.fn().mockResolvedValue(Response.json(done))
  vi.stubGlobal("fetch", request)
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] })
  const { result, unmount } = renderHook(() => useStoryboard("sync", "script-done"))
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  expect(result.current.record?.status).toBe("done")
  expect(request).toHaveBeenCalledTimes(1)
  await act(async () => { await vi.advanceTimersByTimeAsync(36_000) })
  expect(request).toHaveBeenCalledTimes(1)
  unmount()
})
