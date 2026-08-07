import { describe, expect, it } from "vitest"
import {
  MODEL_REGISTRY,
  activeProvider,
  chatModelReasoning,
  chatModelWebSearch,
  modelOptions,
  resolveChatModel,
  resolveModelId,
  resolveVideoAspectRatio,
  resolveVideoQuality,
  videoAspectRatios,
  videoDurationRange,
  videoMaxRefImages,
  videoModelOptions,
  videoNeedsReference,
  videoNeedsVideoRef,
  videoQualities,
  videoSupportsAudio,
} from "./model-registry"

describe("model registry", () => {
  it("every entry maps to an id for the active provider", () => {
    const provider = activeProvider()
    for (const entry of MODEL_REGISTRY) {
      expect(entry.providers[provider]?.length ?? 0).toBeGreaterThan(0)
    }
  })

  it("produces dropdown options per capability", () => {
    const chat = modelOptions("chat").map((o) => o.value)
    expect(chat).toContain("gpt-5.6")
    expect(chat).toContain("deepseek-v4-flash")
    // 生图:gpt-image-2 + nano-banana-pro(Gemini 3 Pro)
    expect(modelOptions("image").map((o) => o.value)).toEqual(["gpt-image-2", "nano-banana-pro"])
    expect(modelOptions("video").map((o) => o.value)).toContain("seedance-ref")
  })

  it("declares chat reasoning capability: DeepSeek/Claude/Gemini-pro 可选,GPT none", () => {
    expect(chatModelReasoning("deepseek-v4-flash")).toBe("optional")
    expect(chatModelReasoning("claude-opus-5")).toBe("optional")
    expect(chatModelReasoning("gemini-3.1-pro")).toBe("optional")
    expect(chatModelReasoning("gpt-5.6")).toBe("none")
    expect(chatModelReasoning("gemini-3.5-flash")).toBe("none")
    // 未知/空 → none(不误报开关)
    expect(chatModelReasoning("no-such")).toBe("none")
    expect(chatModelReasoning(undefined)).toBe("none")
  })

  it("resolveChatModel 解析出供应商真实 ID + 模型族(分派 SDK 用)", () => {
    expect(resolveChatModel("gpt-5.6")).toMatchObject({ providerModelId: "gpt-5.6-sol", family: "openai" })
    expect(resolveChatModel("claude-opus-5")).toMatchObject({ providerModelId: "claude-opus-5", family: "anthropic", reasoning: "optional" })
    expect(resolveChatModel("gemini-3.1-pro")).toMatchObject({ providerModelId: "gemini-3.1-pro-preview", family: "google" })
    // 未知回落默认(第一条 chat 模型)
    expect(resolveChatModel("no-such").providerModelId).toBe("gpt-5.6-sol")
  })

  it("filters video options by sub-kind (i2v vs reference)", () => {
    // 首尾帧(i2v)目前**一个模型都没有** —— seedance-2.0-image-to-video 已下掉,
    // 所以 media-node 的 MODES 里那个模式也禁掉了(不能留个能点开的空下拉)
    expect(videoModelOptions("i2v")).toEqual([])

    const ref = videoModelOptions("ref").map((o) => o.value)
    expect(ref).toContain("seedance-ref")
    expect(ref).toContain("kling-o3-ref")
    expect(ref).toContain("minimax-h3-ref")
  })

  it("时长约束随模型:Seedance 4-15,Kling O3 3-15,未知回落 4-15", () => {
    expect(videoDurationRange("seedance-ref")).toEqual([4, 15])
    expect(videoDurationRange("kling-o3-ref")).toEqual([3, 15])
    expect(videoDurationRange("no-such")).toEqual([4, 15])
  })

  it("resolves canonical ids to provider-specific ids", () => {
    expect(resolveModelId("chat", "gpt-5.6")).toBe("gpt-5.6-sol")
    expect(resolveModelId("chat", "gpt-5.6")).toBe("gpt-5.6-sol")
    expect(resolveModelId("image", "gpt-image-2")).toBe("gpt-image-2")
    // 已注释的生图模型回落到默认(gpt-image-2)
    expect(resolveModelId("image", "seedream-4.5")).toBe("gpt-image-2")
    expect(resolveModelId("video", "seedance-ref")).toBe(
      "seedance-2.0-reference-to-video",
    )
    // Kling 用的是 image-to-video 变体(产品确认),不是 reference-to-video
    expect(resolveModelId("video", "kling-o3-ref")).toBe("kling-o3-image-to-video")
    expect(resolveModelId("video", "minimax-h3-ref")).toBe("minimax-h3-reference-to-video")
  })

  it("falls back to the capability default for unknown or empty values", () => {
    expect(resolveModelId("chat", undefined)).toBe("gpt-5.6-sol")
    expect(resolveModelId("chat", "")).toBe("gpt-5.6-sol")
    expect(resolveModelId("chat", "no-such-model")).toBe("gpt-5.6-sol")
    expect(resolveModelId("image", null)).toBe("gpt-image-2")
  })
})

describe("视频模型的参数能力(UI 按它渲染,不能共用一份常量)", () => {
  it("MiniMax H3 只有 768p/2k,且不支持生成音频", () => {
    expect(videoQualities("minimax-h3-ref")).toEqual(["768p", "2k"])
    expect(videoSupportsAudio("minimax-h3-ref")).toBe(false)
  })

  it("Seedance 保持原来那套,支持生成音频", () => {
    expect(videoQualities("seedance-ref")).toEqual(["480p", "720p", "1080p", "4k"])
    expect(videoSupportsAudio("seedance-ref")).toBe(true)
  })

  it("换模型时把非法档位纠正过来 —— 界面不能显示这个模型不认的值", () => {
    // 从 Seedance 的 720p 切到 MiniMax:720p 不在它的档里,得回落到默认
    expect(resolveVideoQuality("minimax-h3-ref", "720p")).toBe("768p")
    expect(resolveVideoQuality("minimax-h3-ref", "2k")).toBe("2k")
    // 反过来也一样
    expect(resolveVideoQuality("seedance-ref", "768p")).toBe("720p")
    expect(resolveVideoQuality("seedance-ref", "1080p")).toBe("1080p")
  })

  it("未知模型给安全缺省(不要抛,画布上可能存着老节点)", () => {
    expect(videoQualities("no-such-model")).toEqual(["480p", "720p", "1080p"])
    expect(videoSupportsAudio("no-such-model")).toBe(true)
    expect(resolveVideoQuality("no-such-model", undefined)).toBe("720p")
  })

  it("每个视频模型的默认档位都必须在它自己的档位表里", () => {
    for (const kind of ["i2v", "ref"] as const) {
      for (const opt of videoModelOptions(kind)) {
        const allowed = videoQualities(opt.value)
        expect(allowed, opt.value).toContain(resolveVideoQuality(opt.value, undefined))
      }
    }
  })
})

describe("画幅与「必须有参考素材」", () => {
  it("MiniMax H3 的画幅集更宽(文档明确支持),Seedance 保持保守集", () => {
    expect(videoAspectRatios("minimax-h3-ref")).toContain("21:9")
    expect(videoAspectRatios("seedance-ref")).toContain("21:9")
  })

  it("换模型时纠正非法画幅", () => {
    // Seedance 文档里 21:9 是合法的,不该被纠正掉;Kling 只有三档,21:9 才要回落
    expect(resolveVideoAspectRatio("seedance-ref", "21:9")).toBe("21:9")
    expect(resolveVideoAspectRatio("kling-o3-ref", "21:9")).toBe("16:9")
    expect(resolveVideoAspectRatio("minimax-h3-ref", "21:9")).toBe("21:9")
    expect(resolveVideoAspectRatio("seedance-ref", "9:16")).toBe("9:16")
  })

  it("reference-to-video 类模型必须有参考素材,首帧类不必", () => {
    // 只给文字会被供应商拒,所以 UI 在按钮上就拦住
    expect(videoNeedsReference("minimax-h3-ref")).toBe(true)
    expect(videoNeedsReference("seedance-ref")).toBe(true)
    expect(videoNeedsReference("kling-o3-ref")).toBe(true)
    // 目前没有模型要求必须传视频(机制留着给将来的 reference-to-video 变体)
    expect(videoNeedsVideoRef("kling-o3-ref")).toBe(false)
    expect(videoNeedsVideoRef("seedance-ref")).toBe(false)
    expect(videoNeedsVideoRef("minimax-h3-ref")).toBe(false)
    expect(videoNeedsReference("no-such-model")).toBe(false)
  })

  it("每个视频模型的默认画幅都在自己的画幅集里", () => {
    for (const kind of ["i2v", "ref"] as const) {
      for (const opt of videoModelOptions(kind)) {
        expect(videoAspectRatios(opt.value), opt.value).toContain(
          resolveVideoAspectRatio(opt.value, undefined),
        )
      }
    }
  })
})

describe("参数逐条对齐 Evolink 文档(2026-08-07 查的)", () => {
  it("三个视频模型的参数集互不相同 —— 所以不能共用常量", () => {
    const fingerprint = (id: string) =>
      JSON.stringify([videoQualities(id), videoAspectRatios(id), videoSupportsAudio(id), videoMaxRefImages(id)])
    const ids = ["seedance-ref", "kling-o3-ref", "minimax-h3-ref"]
    // 三个模型三套参数,一个都不重复
    expect(new Set(ids.map(fingerprint)).size).toBe(3)
  })

  it("Kling O3(image-to-video):无 480p、不支持音频、参考图 ≤7", () => {
    expect(videoDurationRange("kling-o3-ref")).toEqual([3, 15])
    expect(videoQualities("kling-o3-ref")).toEqual(["720p", "1080p", "4k"])
    expect(videoSupportsAudio("kling-o3-ref")).toBe(false)
    expect(videoMaxRefImages("kling-o3-ref")).toBe(7)
  })

  it("各家参考图上限不同(超了整条请求会被拒,不是静默截断)", () => {
    expect(videoMaxRefImages("seedance-ref")).toBe(9)
    expect(videoMaxRefImages("minimax-h3-ref")).toBe(9)
  })
})

describe("联网搜索只剩 Gemini 一条路(2026-08-07 三次 400 之后的结论)", () => {
  it("只有 Gemini 原生族标了 webSearch", () => {
    // GPT / DeepSeek 的 web_search 只在 /v1/responses 上有,而那条口跑不了多轮历史:
    // Evolink 路由到多个上游 Azure 实例,服务端 item id 只在创建它的实例上有效。
    // 这条盯着别再把它们标回 true —— 标了会让整轮请求 400,比没有这个能力更糟
    expect(chatModelWebSearch("gemini-3.1-pro")).toBe(true)
    expect(chatModelWebSearch("gpt-5.6")).toBe(false)
    expect(chatModelWebSearch("deepseek-v4-flash")).toBe(false)
    expect(chatModelWebSearch("claude-opus-5")).toBe(false)
    expect(chatModelWebSearch("gemini-3.5-flash")).toBe(false)
  })

  it("标了 webSearch 的必须是 family=google —— 别的族要么没有、要么走不通", () => {
    for (const o of modelOptions("chat")) {
      if (!chatModelWebSearch(o.value)) continue
      expect(resolveChatModel(o.value).family, o.value).toBe("google")
    }
  })
})
