// 用模拟的供应商结果验证逐句产物、失败恢复和实际帧数排期。
import { expect, it, vi } from "vitest"
import { parseVideoDoc } from "@/lib/video-dsl/schema"
import { initializeEdit } from "./initialize-edit"
import { voiceLines } from "./voice-lines"

it("按台词 ID 保存成功结果，下次继续处理失败句子", async () => {
  const doc = parseVideoDoc({ version: 2, scenes: [{ id: "s", kind: "story", lines: [
    { id: "l1", text: "第一句" }, { id: "l2", text: "第二句" },
  ] }] })!
  const onVoice = vi.fn()
  const onFailure = vi.fn()
  const options = {
    synthesize: vi.fn().mockResolvedValueOnce({ audioUrl: "https://example.test/one.mp3", durationSec: 2 }).mockRejectedValueOnce(new Error("配音服务暂时不可用")),
    onVoice, onFailure, onProgress: vi.fn(),
  }
  const first = await voiceLines(doc.scenes, options)
  expect(onVoice).toHaveBeenCalledWith(expect.objectContaining({ sceneId: "s", lineId: "l1", durationSec: 2 }))
  expect(onFailure).toHaveBeenCalledOnce()
  const second = await voiceLines(first, { ...options, synthesize: async () => ({ audioUrl: "https://example.test/two.mp3", durationSec: 1 }) })
  const [, subtitle, voice] = initializeEdit({ ...doc, scenes: second }, { aspect: "16:9", style: "news" }).tracks
  expect(subtitle.clips.map((clip) => clip.startFrame)).toEqual([0, 64])
  expect(voice.clips.map((clip) => clip.durationInFrames)).toEqual([60, 30])
})
