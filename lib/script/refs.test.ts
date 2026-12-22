import { describe, expect, it } from "vitest"
import { anchorPrompt, audioAnchor, collectAssetRefs, handwrittenRefTokens, refToken, refUrls, withAudioAnchor } from "./refs"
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

  it("资产名互为前缀时不许把长名截断(@模特二 不能变成 @image1二)", () => {
    const assets = [asset("模特", "https://x/1.jpg"), asset("模特二", "https://x/2.jpg")]
    const prompt = "左边是 @模特,右边是 @模特二"
    const refs = collectAssetRefs(prompt, assets)
    const out = anchorPrompt(prompt, refs, "seedance-ref")
    expect(out).toContain("左边是 @image1,右边是 @image2")
    expect(out).not.toContain("@image1二")
  })

  it("仅引用长名资产时不会误收前缀短名资产占槽位", () => {
    const assets = [asset("咖啡馆", "https://x/1.jpg"), asset("咖啡馆二楼", "https://x/2.jpg")]
    const refs = collectAssetRefs("@咖啡馆二楼 窗边，回头看 @咖啡馆二楼", assets)
    expect(refs.map((r) => [r.asset.name, r.slot])).toEqual([["咖啡馆二楼", 1]])
  })

  it("引用语法按模型解析:Seedance @imageN / Kling <<<image_N>>>", () => {
    expect(refToken(2, "seedance-ref")).toBe("@image2")
    expect(refToken(2, "kling-o3-ref")).toBe("<<<image_2>>>")
  })

  it("没有参考图时提示词原样返回", () => {
    expect(anchorPrompt("随便写点什么", [])).toBe("随便写点什么")
  })
})

describe("音频锚定", () => {
  it("Seedance:点明「背景BGM参考 @audioN」——只传 URL 模型不知道拿它干什么", () => {
    const anchor = audioAnchor(1, "seedance-ref")
    expect(anchor).toContain("背景BGM参考 @audio1")
    expect(anchor).toContain("不要另配音乐")
  })

  it("多段音频按序编号", () => {
    expect(audioAnchor(2, "seedance-ref")).toContain("@audio1、@audio2")
  })

  it("Kling 不加这一句:@audioN 是 Seedance 的语法,硬写会污染提示词", () => {
    expect(audioAnchor(1, "kling-o3-ref")).toBe("")
  })

  it("没接音频就什么都不加", () => {
    expect(audioAnchor(0, "seedance-ref")).toBe("")
    expect(withAudioAnchor("原提示词", 0, "seedance-ref")).toBe("原提示词")
  })

  it("锚定句放在提示词最前面,原文不动", () => {
    const merged = withAudioAnchor("女孩转身走向窗边", 1, "seedance-ref")
    expect(merged.startsWith("背景BGM参考 @audio1")).toBe(true)
    expect(merged).toContain("女孩转身走向窗边")
  })
})

describe("手写的模型侧 token 检测", () => {
  it("认出手写的 @imageN —— 那是转换产物,写了引用就失效", () => {
    expect(handwrittenRefTokens("@image1 是女剑士")).toEqual(["@image1"])
    expect(handwrittenRefTokens("@image 2 也算")).toEqual(["@image 2"])
  })

  it("历史的中文形式也要抓 —— 2026-08-07 之前教的是 @图片N,老提示词里还有", () => {
    expect(handwrittenRefTokens("@图片1 是女剑士")).toEqual(["@图片1"])
    expect(handwrittenRefTokens("BGM 用 @音频1")).toEqual(["@音频1"])
  })

  it("认出 Kling / 其它族的 token", () => {
    expect(handwrittenRefTokens("<<<image_1>>> 走过")).toEqual(["<<<image_1>>>"])
    expect(handwrittenRefTokens("<<<element_2>>>")).toEqual(["<<<element_2>>>"])
    expect(handwrittenRefTokens("<<<video_1>>>")).toEqual(["<<<video_1>>>"])
  })

  it("同一个 token 出现多次只报一次", () => {
    expect(handwrittenRefTokens("@image1 和 @image1 又是 @image1")).toEqual(["@image1"])
  })

  it("多个不同 token 全部列出", () => {
    expect(handwrittenRefTokens("@image1 对上 @image2")).toEqual(["@image1", "@image2"])
  })

  it("正常的 @资产名 不误报 —— 这才是该写的形式", () => {
    expect(handwrittenRefTokens("@绛线 与 @玄枭 对峙")).toEqual([])
    expect(handwrittenRefTokens("@动漫角色资产页｜绛线·绯红剑风 后脚压低")).toEqual([])
  })

  it("名字里带「图片」但不是 token 形式的不误报", () => {
    expect(handwrittenRefTokens("@参考图片集 是场景参考")).toEqual([])
    expect(handwrittenRefTokens("这张图片很好")).toEqual([])
  })
})

describe("各模型的锚定语法(写错就等于没引用)", () => {
  it("Seedance 两个版本统一用 @imageN(2026-08-07 按官方文档从 @图片N 改过来)", () => {
    expect(refToken(1, "seedance-ref")).toBe("@image1")
    expect(refToken(2, "seedance-2.5-ref")).toBe("@image2")
  })

  it("Kling 用 <<<image_N>>>;MiniMax 没有锚定语法,用正文里的 Image N", () => {
    expect(refToken(1, "kling-o3-ref")).toBe("<<<image_1>>>")
    expect(refToken(3, "minimax-h3-ref")).toBe("Image 3")
  })

  it("不传模型时回落到 Seedance 2.0 的形式", () => {
    expect(refToken(1, undefined)).toBe("@image1")
  })

  it("音频锚定同理,两个版本都用 @audioN", () => {
    expect(audioAnchor(2, "seedance-2.5-ref")).toContain("@audio1")
    expect(audioAnchor(2, "seedance-ref")).toContain("@audio2")
  })

  it("非 Seedance 不加音频锚定 —— 它们没有这个写法,硬写只是污染提示词", () => {
    expect(audioAnchor(2, "kling-o3-ref")).toBe("")
    expect(audioAnchor(2, "minimax-h3-ref")).toBe("")
  })

  it("素材名里带 image/图片 但不是 token 形式的不误报", () => {
    expect(handwrittenRefTokens("@image_ref 是场景参考")).toEqual([])
    expect(handwrittenRefTokens("@参考图片集 走过街道")).toEqual([])
  })
})
