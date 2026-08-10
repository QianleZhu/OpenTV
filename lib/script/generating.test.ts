import { describe, expect, it } from "vitest"
import {
  IMAGE_GENERATING_WINDOW_MS,
  VIDEO_GENERATING_WINDOW_MS,
  generatingKeys,
  isGenerating,
} from "./generating"
import type { ScriptAsset, Shot } from "./types"

const NOW = Date.parse("2026-08-10T12:00:00Z")
const ago = (ms: number) => new Date(NOW - ms).toISOString()

describe("isGenerating", () => {
  it("窗口内算生成中,过窗即失效 —— 服务端崩溃清不掉标记时不能永远转圈", () => {
    expect(isGenerating(ago(1_000), IMAGE_GENERATING_WINDOW_MS, NOW)).toBe(true)
    expect(isGenerating(ago(IMAGE_GENERATING_WINDOW_MS + 1), IMAGE_GENERATING_WINDOW_MS, NOW)).toBe(false)
  })

  it("空值/坏时间戳/未来时间都不算生成中", () => {
    expect(isGenerating(null, IMAGE_GENERATING_WINDOW_MS, NOW)).toBe(false)
    expect(isGenerating(undefined, IMAGE_GENERATING_WINDOW_MS, NOW)).toBe(false)
    expect(isGenerating("not-a-date", IMAGE_GENERATING_WINDOW_MS, NOW)).toBe(false)
    expect(isGenerating(new Date(NOW + 60_000).toISOString(), IMAGE_GENERATING_WINDOW_MS, NOW)).toBe(false)
  })
})

describe("generatingKeys", () => {
  it("键与客户端内存 busy 的键一致(asset:/frame:/video:),窗口按图/视频分开", () => {
    const assets: ScriptAsset[] = [
      { id: "a1", kind: "character", name: "打工喵", generatingAt: ago(1_000) },
      { id: "a2", kind: "scene", name: "出租屋", generatingAt: ago(IMAGE_GENERATING_WINDOW_MS + 1) },
    ]
    const shots: Shot[] = [
      // 生视频窗口比生图长得多:同一个时间点,图算过期、视频还在窗口内
      { id: "s1", frameGeneratingAt: ago(IMAGE_GENERATING_WINDOW_MS + 1), videoGeneratingAt: ago(10 * 60_000) },
      { id: "s2" },
    ]
    expect(generatingKeys({ assets, shots }, NOW)).toEqual(new Set(["asset:a1", "video:s1"]))
    expect(isGenerating(ago(10 * 60_000), VIDEO_GENERATING_WINDOW_MS, NOW)).toBe(true)
  })

  it("空记录不炸", () => {
    expect(generatingKeys(null, NOW).size).toBe(0)
    expect(generatingKeys({}, NOW).size).toBe(0)
  })
})
