import { expect, it } from "vitest"
import { resolveLooks, resolveShotSceneId } from "./looks"
import type { ScriptAsset, Shot } from "./types"

// 修改林夏的绑定只影响她在引用序列中的位置。
it("多人同场可覆盖造型、固定旧版并在撤销后跟随场景", () => {
  const assets: ScriptAsset[] = [
    { id: "a", name: "林夏", kind: "character", imageUrl: "base", sceneAppearances: { home: "sleep" },
      appearances: [
        { id: "sleep", name: "睡衣", selectedId: "v", versions: [{ id: "v", url: "sleep" }] },
        { id: "suit", name: "西装", selectedId: "2", versions: [{ id: "1", url: "black" }, { id: "2", url: "white" }] },
      ] },
    { id: "b", name: "张明", kind: "character", imageUrl: "zhang" },
    { id: "c", name: "会议室", kind: "scene", imageUrl: "room" },
  ]
  const shot: Shot = { id: "03", sceneId: "home" }
  const read = () => resolveLooks(shot, assets, "@会议室 @林夏 看向 @张明").refs.map(r => r.asset.imageUrl)
  expect(read()).toEqual(["room", "sleep", "zhang"])
  shot.characters = [{ characterId: "a", appearanceId: "suit" }]
  expect(read()).toEqual(["room", "white", "zhang"])
  shot.characters[0].versionId = "1"
  expect(read()).toEqual(["room", "black", "zhang"])
  shot.characters[0].versionId = "missing"
  expect(read()).toEqual(["room", "zhang"])
  shot.characters = []
  expect(read()).toEqual(["room", "sleep", "zhang"])
})

it("未填 sceneId 时按场景资产自动识别（最长名优先），不把画面描述当场景 key", () => {
  const assets: ScriptAsset[] = [
    {
      id: "linmo",
      name: "林默",
      kind: "character",
      imageUrl: "base",
      defaultAppearanceId: "black",
      sceneAppearances: { cafe: "white", cafe2f: "coat" },
      appearances: [
        { id: "black", name: "黑西装", selectedId: "v1", versions: [{ id: "v1", url: "black.png" }] },
        { id: "white", name: "白西装", selectedId: "v1", versions: [{ id: "v1", url: "white.png" }] },
        { id: "coat", name: "风衣", selectedId: "v1", versions: [{ id: "v1", url: "coat.png" }] },
      ],
    },
    { id: "cafe", name: "咖啡馆", kind: "scene", imageUrl: "cafe.png" },
    { id: "cafe2f", name: "咖啡馆二楼", kind: "scene", imageUrl: "cafe2f.png" },
  ]

  // 两镜画面描述完全不同，但都在咖啡馆 → 共享 cafe 的场景默认造型（白西装）
  const s1: Shot = { id: "1", scene: "晨光照进咖啡馆，林默推门" }
  const s2: Shot = { id: "2", scene: "傍晚的咖啡馆角落，林默低头看表" }
  expect(resolveShotSceneId(s1, assets)).toBe("cafe")
  expect(resolveShotSceneId(s2, assets)).toBe("cafe")
  expect(resolveLooks(s1, assets, "@林默 推门").refs.map(r => r.asset.imageUrl)).toEqual(["white.png"])
  expect(resolveLooks(s2, assets, "@林默 看表").refs.map(r => r.asset.imageUrl)).toEqual(["white.png"])

  // 前缀冲突时优先匹配更长的场景名「咖啡馆二楼」
  const s3: Shot = { id: "3", scene: "雨夜" }
  expect(resolveLooks(s3, assets, "@咖啡馆二楼 窗边 @林默").refs.map(r => r.asset.imageUrl)).toEqual(["cafe2f.png", "coat.png"])

  // 显式 sceneId 优先于自动识别
  const s4: Shot = { id: "4", sceneId: "cafe", scene: "咖啡馆二楼" }
  expect(resolveShotSceneId(s4, assets, "@咖啡馆二楼 @林默")).toBe("cafe")

  // 未匹配到任何场景资产时返回 undefined，不把整句画面描述当 key
  const s5: Shot = { id: "5", scene: "一条空荡荡的街道" }
  expect(resolveShotSceneId(s5, assets, "@林默 独行")).toBeUndefined()
  expect(resolveLooks(s5, assets, "@林默 独行").refs.map(r => r.asset.imageUrl)).toEqual(["black.png"])
})
