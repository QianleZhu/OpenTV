import { describe, expect, it } from "vitest"
import { resolveVideoSelection } from "@/lib/ai/model-registry"
import { resolveLooks } from "@/lib/script/looks"
import { anchorPrompt, refUrls } from "@/lib/script/refs"
import type { ScriptAsset, Shot } from "@/lib/script/types"
import { diffStoryShot } from "./story"

const baseAssets = (selectedId = "v3"): ScriptAsset[] => [
  {
    id: "linxia",
    name: "林夏",
    kind: "character",
    imageUrl: "https://example.org/base.png",
    defaultAppearanceId: "suit",
    appearances: [
      {
        id: "suit",
        name: "西装",
        selectedId,
        versions: [
          { id: "v3", url: "https://example.org/suit-black.png" },
          { id: "v4", url: "https://example.org/suit-white.png" },
        ],
      },
      {
        id: "gown",
        name: "晚礼服",
        selectedId: "missing",
        versions: [],
      },
    ],
  },
  { id: "office", name: "会议室", kind: "scene", imageUrl: "https://example.org/office.png" },
]

describe("diffStoryShot", () => {
  const params = { targets: ["n1"] }
  const binding = { script: "script", id: "s1", kind: "frame" as const }

  it("固定旧版不受换装影响，跟随选图检测参考图与提示词变化，回切后恢复可复用", () => {
    const assetsV3 = baseAssets("v3")
    const assetsV4 = baseAssets("v4")
    const shot: Shot = { id: "s1", imagePrompt: "@林夏 在 @会议室 展示方案" }
    const { refs } = resolveLooks(shot, assetsV3, shot.imagePrompt!)
    const snap = { prompt: anchorPrompt(shot.imagePrompt!, refs), previous: null, imageUrls: refUrls(refs) }

    expect(diffStoryShot(binding, [shot], assetsV3, params, snap)).toBeNull()
    expect(diffStoryShot(binding, [shot], assetsV4, params, snap)).toEqual({ reason: "参考图" })
    expect(diffStoryShot(binding, [{ ...shot, imagePrompt: "@林夏 在 @会议室 喝咖啡" }], assetsV4, params, snap))
      .toEqual({ reason: "提示词、参考图" })

    // 固定到 V3 后，即使全局已切到 V4 仍可复用；切回 V3 同样恢复可复用
    const pinned: Shot = { ...shot, characters: [{ characterId: "linxia", appearanceId: "suit", versionId: "v3" }] }
    expect(diffStoryShot(binding, [pinned], assetsV4, params, snap)).toBeNull()
    expect(diffStoryShot(binding, [shot], assetsV3, params, snap)).toBeNull()
  })

  it("缺少造型图或提示词时标记依赖缺失，不阻塞同组其他镜头预览", () => {
    const assets = baseAssets("v3")
    const shot: Shot = { id: "s1", imagePrompt: "@林夏 在 @会议室 展示方案" }
    const { refs } = resolveLooks(shot, assets, shot.imagePrompt!)
    const snap = { prompt: anchorPrompt(shot.imagePrompt!, refs), previous: null, imageUrls: refUrls(refs) }

    const missingLook: Shot = { ...shot, characters: [{ characterId: "linxia", appearanceId: "gown" }] }
    expect(diffStoryShot(binding, [missingLook], assets, params, snap)).toEqual({
      reason: "分镜 s1 缺少造型图 林夏 · 晚礼服",
      missing: true,
    })

    expect(diffStoryShot(binding, [{ ...shot, imagePrompt: "" }], assets, params, snap)).toEqual({
      reason: "分镜 s1 缺少提示词",
      missing: true,
    })
  })

  it("视频镜头时长变化时报告时长变化", () => {
    const assets = baseAssets("v3")
    const shot: Shot = { id: "s1", videoPrompt: "@林夏 在 @会议室 转身", duration: 5 }
    const model = resolveVideoSelection(undefined, undefined)
    const { refs } = resolveLooks(shot, assets, shot.videoPrompt!)
    const snap = { prompt: anchorPrompt(shot.videoPrompt!, refs, model), previous: null, imageUrls: refUrls(refs), durationSec: 5 }
    const videoBinding = { script: "script", id: "s1", kind: "video" as const }

    expect(diffStoryShot(videoBinding, [shot], assets, params, snap)).toBeNull()
    expect(diffStoryShot(videoBinding, [{ ...shot, duration: 8 }], assets, params, snap)).toEqual({ reason: "时长" })
  })
})
