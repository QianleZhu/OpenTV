import { describe, expect, it } from "vitest"
import { resolveAssetSlices } from "./asset-ref"

describe("resolveAssetSlices", () => {
  const store = new Map([
    ["a1", { url: "https://oss.test/hero.png", kind: "image" }],
    ["a2", { url: "https://oss.test/voice.mp3", kind: "audio" }],
  ])
  const lookup = async (id: string) => store.get(id) ?? null

  it("resolves bound asset nodes into slices keyed by nodeId, skipping others", async () => {
    const { slices, missing } = await resolveAssetSlices(
      [
        { id: "img", type: "asset_image", config: { assetId: "a1" } },
        { id: "aud", type: "asset_audio", config: { assetId: "a2" } },
        { id: "novid", type: "asset_video", config: {} }, // 未绑定,跳过
        { id: "script", type: "script" }, // 非素材节点,跳过
      ],
      lookup,
    )
    expect(slices).toEqual({
      img: { url: "https://oss.test/hero.png", kind: "image", assetId: "a1" },
      aud: { url: "https://oss.test/voice.mp3", kind: "audio", assetId: "a2" },
    })
    expect(missing).toEqual([])
  })

  it("reports bound-but-unresolvable assets as missing, not in slices", async () => {
    const { slices, missing } = await resolveAssetSlices(
      [{ id: "img", type: "asset_image", config: { assetId: "gone" } }],
      lookup,
    )
    expect(slices).toEqual({})
    expect(missing).toEqual([{ nodeId: "img", assetId: "gone" }])
  })

  it("treats an asset with a null url as missing (unusable)", async () => {
    const { slices, missing } = await resolveAssetSlices(
      [{ id: "img", type: "asset_image", config: { assetId: "nourl" } }],
      async () => ({ url: null, kind: "image" }),
    )
    expect(slices).toEqual({})
    expect(missing).toEqual([{ nodeId: "img", assetId: "nourl" }])
  })
})
