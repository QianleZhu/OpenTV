import { describe, expect, it } from "vitest"
import { anchorPrompt, audioAnchor, collectAssetRefs, refToken, refUrls, withAudioAnchor } from "./refs"
import type { ScriptAsset } from "./types"

const asset = (name: string, imageUrl?: string): ScriptAsset =>
  ({ id: name, kind: "character", name, imageUrl }) as ScriptAsset

describe("参考图锚定", () => {
  it("按提示词里首次出现的顺序编号,没图的资产不占位", () => {
    const assets = [asset("小美", "https://x/1.jpg"), asset("阿强", "https://x/2.jpg"), asset("路人")]
    const refs = collectAssetRefs("先拍 @阿强,再拍 @小美,@路人 不出现", assets)
    expect(refs.map((r) => [r.asset.name, r.slot])).toEqual([
      ["阿强", 1],
      ["小美", 2],
    ])
    expect(refUrls(refs)).toEqual(["https://x/2.jpg", "https://x/1.jpg"])
  })

  it("必须带 @:裸名字不算引用,不白占参考图额度", () => {
    const assets = [asset("模特", "https://x/m.jpg"), asset("分镜图", "https://x/s.jpg")]
    // 「模特主体=」这种顺口提到,不该把模特图挂上去
    expect(collectAssetRefs("模特主体=@模特", assets).map((r) => r.asset.name)).toEqual(["模特"])
    expect(collectAssetRefs("模特走进房间,分镜图见附件", assets)).toEqual([])
  })

  it("排序看的是 @名字 的位置,不是裸名字的位置", () => {
    const assets = [asset("模特", "https://x/m.jpg"), asset("分镜图", "https://x/s.jpg")]
    // 裸「模特」在最前,但第一个真引用是 @分镜图 → 它才该是 图片1
    const refs = collectAssetRefs("模特走位:先给 @分镜图 的构图,再拍 @模特", assets)
    expect(refs.map((r) => [r.asset.name, r.slot])).toEqual([
      ["分镜图", 1],
      ["模特", 2],
    ])
  })

  it("资产名互为前缀时不许把长名截断(@模特二 不能变成 @图片1二)", () => {
    const assets = [asset("模特", "https://x/1.jpg"), asset("模特二", "https://x/2.jpg")]
    const prompt = "左边是 @模特,右边是 @模特二"
    const refs = collectAssetRefs(prompt, assets)
    const out = anchorPrompt(prompt, refs, "seedance-ref")
    expect(out).toContain("左边是 @图片1,右边是 @图片2")
    expect(out).not.toContain("@图片1二")
  })

  it("引用语法按模型解析:Seedance @图片N / Kling <<<image_N>>>", () => {
    expect(refToken(2, "seedance-ref")).toBe("@图片2")
    expect(refToken(2, "kling-o3-ref")).toBe("<<<image_2>>>")
  })

  it("没有参考图时提示词原样返回", () => {
    expect(anchorPrompt("随便写点什么", [])).toBe("随便写点什么")
  })
})

describe("音频锚定", () => {
  it("Seedance:点明「背景BGM参考 @音频N」——只传 URL 模型不知道拿它干什么", () => {
    const anchor = audioAnchor(1, "seedance-ref")
    expect(anchor).toContain("背景BGM参考 @音频1")
    expect(anchor).toContain("不要另配音乐")
  })

  it("多段音频按序编号", () => {
    expect(audioAnchor(2, "seedance-ref")).toContain("@音频1、@音频2")
  })

  it("Kling 不加这一句:@音频N 是 Seedance 的语法,硬写会污染提示词", () => {
    expect(audioAnchor(1, "kling-o3-ref")).toBe("")
  })

  it("没接音频就什么都不加", () => {
    expect(audioAnchor(0, "seedance-ref")).toBe("")
    expect(withAudioAnchor("原提示词", 0, "seedance-ref")).toBe("原提示词")
  })

  it("锚定句放在提示词最前面,原文不动", () => {
    const merged = withAudioAnchor("女孩转身走向窗边", 1, "seedance-ref")
    expect(merged.startsWith("背景BGM参考 @音频1")).toBe(true)
    expect(merged).toContain("女孩转身走向窗边")
  })
})
