import { expect, it } from "vitest"
import { resolveLooks } from "./looks"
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
