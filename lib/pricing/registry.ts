// 积分定价的**唯一事实源**:上游单价 + 倍率 + 汇率。纯数据 + 纯函数,客户端也能 import
// (按钮上要实时标价,详见 quote.ts 的头注)。
//
// ## 为什么积分不是「一次生成 = 1 分」
// Seedance 2.5 跑 4 秒和跑 30 秒差 7.5 倍。一口价会让长视频亏死、短视频宰客,
// 而且用户永远学不会「时长和画质是要花钱的」。所以积分是**钱的单位**,不是次数的单位。
//
// ## 单位
// 1 积分 = ¥0.01(1 分钱)。这个比例沿用 lib/mock/app-data.ts 里的充值档(10000 积分 / ¥100)。
// 内部一律整数积分,扣费时**向上取整** —— 不留小数就不会有对不上的分币。
//
// 公开费率以实际调用的模型路由为准。视频参考路由有独立的秒数口径，
// 图片分辨率与参考图单独计价，文本用量按未命中、命中和缓存写入结算。
// 公开长期费率作为默认值；线上可通过 PricingOverride 调整，不依赖账号折扣。

import type { ModelCapability } from "@/lib/ai/model-registry"

/// 1 积分值多少人民币。改这个等于改所有价格,基本不该动
export const CREDIT_CNY = 0.01

/// 全局旋钮。都能被 PricingOverride 覆盖(键见 CONFIG_KEYS)
export const PRICING_CONFIG = {
  /// 新用户赠送多少积分(第一次要花钱之前自动发一次)。
  /// 密钥改成全站一把之后余额从 0 开始,不送的话新人一次生成都跑不了。
  /// 2000 分 = ¥20，生成时按所选模型和档位计费。
  /// 设 0 = 不送,只能等管理员手动发。
  signupCredits: 2000,
  /// 美元兑人民币。**往保守了设**:汇率反向跑动会直接吃掉毛利
  usdToCny: 7.2,
  /// 售价 ÷ 我们的上游成本。倍率里包含的不只是利润:
  /// 失败重试 3 次(上游按次收)、OSS 转存与存储、轮询与渲染,都摊在这儿
  markup: {
    video: 1.5,
    image: 2.0,
    /// 文本按实际用量结算，倍率与视频相同。
    /// **设成 0 就是回到「文本免费」** —— 那条路代码上仍然通,有单测盯着。
    text: 1.5,
  },
} as const

export type PricingKind = Extract<ModelCapability, "chat" | "image" | "video">

/// 视频:按输出秒计价,**每个画质档一个单价**
export type VideoPricing = {
  kind: "video"
  /// 画质档 → 每秒美元(**无视频参考**时,按输出秒计)。
  /// 键要和 model-registry 的 videoQualities 对得上
  usdPerSecond: Record<string, number>
  /// 视频参考档的单价和计费输入时长规则。
  videoRef?: {
    usdPerSecond: Record<string, number>
    /// Seedance 的计费输入至少等于输出时长，Wan 直接累加参考视频时长。
    minInputEqualsOutput?: boolean
  }
  /// 参考图超过 freeCount 张之后，每多一张加钱。
  extraImage?: { freeCount: number; usdEach: number }
}

/// 图片:按张计价,**每个档位一个单价**
export type ImagePricing = {
  kind: "image"
  /// 档位 → 每张美元
  usdPerImage: Record<string, number>
  /// 未指定分辨率时的报价档。
  defaultTier: string
  /// 每张参考图的输入费用。
  usdPerRefImage?: number
}

/// 文本按 token 计价，AI SDK 会区分普通输入、缓存命中和缓存写入。
export type TextPricing = {
  kind: "chat"
  /// 未命中缓存的输入
  usdPerMTokIn: number
  /// 缓存命中的输入(便宜一个数量级)
  usdPerMTokCacheRead: number
  /// 写入缓存的输入(通常比全价贵一点)。拿不到该模型的数字时填成和 usdPerMTokIn 一样
  usdPerMTokCacheWrite: number
  usdPerMTokOut: number
}

export type ModelPricing = VideoPricing | ImagePricing | TextPricing

export type PricingEntry = {
  /// 规范模型 id(lib/ai/model-registry.ts 的 id)。**不用供应商 id** ——
  /// 定价是我们的商业事实,而供应商 id 会换(Kling 那个换过两次)
  modelId: string
  pricing: ModelPricing
  /// 数字是不是在费率卡上逐行核对过。false 的会在管理页标红
  verified: boolean
  /// 出处 / 存疑点,展示在管理页
  note?: string
}

// Evolink 公开价，核对日期 2026-12-12。档位与实际请求参数对应。
export const PRICING_REGISTRY: PricingEntry[] = [
  {
    modelId: "seedance-2.0-mini-ref",
    pricing: {
      kind: "video",
      usdPerSecond: { "480p": 0.019, "720p": 0.04 },
      videoRef: { usdPerSecond: { "480p": 0.012, "720p": 0.025 }, minInputEqualsOutput: true },
    },
    verified: true,
    note: "参考图或音频按输出秒；视频参考按输出加计费输入秒",
  },
  {
    modelId: "wan-3.0-ref",
    pricing: {
      kind: "video",
      usdPerSecond: { "480p": 0.0375, "720p": 0.075, "1080p": 0.15 },
      videoRef: { usdPerSecond: { "480p": 0.0375, "720p": 0.075, "1080p": 0.15 } },
    },
    verified: true,
    note: "传入视频参考时累加输入和输出时长",
  },
  {
    modelId: "seedance-2.5-ref",
    pricing: {
      kind: "video",
      usdPerSecond: { "480p": 0.138, "720p": 0.296, "1080p": 0.739, "4k": 1.182 },
      videoRef: {
        usdPerSecond: { "480p": 0.084, "720p": 0.18, "1080p": 0.45, "4k": 0.724 },
        minInputEqualsOutput: true,
      },
    },
    verified: true,
    note: "参考图或音频按输出秒；视频参考按输出加计费输入秒",
  },
  {
    modelId: "seedream-5.0-flash",
    pricing: { kind: "image", usdPerImage: { "1K": 0.015, "1.5K": 0.015, "2K": 0.015 }, defaultTier: "2K" },
    verified: true,
    note: "输出按张，10 张参考图额度内免费",
  },
  {
    modelId: "nano-banana-3",
    pricing: {
      kind: "image",
      usdPerImage: { "1K": 0.031, "2K": 0.046, "4K": 0.103, "8K": 0.307 },
      defaultTier: "1K",
      usdPerRefImage: 0.0016,
    },
    verified: true,
    note: "输出图和参考图按张扣积分，提示词和思考的上游费用摊入图片倍率",
  },
  { modelId: "doubao-seed-2-1-lite", pricing: { kind: "chat", usdPerMTokIn: 0.106, usdPerMTokCacheRead: 0.023, usdPerMTokCacheWrite: 0.106, usdPerMTokOut: 0.358 }, verified: true },
  { modelId: "deepseek-v4.1-flash", pricing: { kind: "chat", usdPerMTokIn: 0.265, usdPerMTokCacheRead: 0.0059, usdPerMTokCacheWrite: 0.265, usdPerMTokOut: 1.059 }, verified: true },
  { modelId: "glm-5.3-flash", pricing: { kind: "chat", usdPerMTokIn: 0.106, usdPerMTokCacheRead: 0.031, usdPerMTokCacheWrite: 0.106, usdPerMTokOut: 0.371 }, verified: true },
  { modelId: "gemini-3.5-flash-lite", pricing: { kind: "chat", usdPerMTokIn: 0.286, usdPerMTokCacheRead: 0.03, usdPerMTokCacheWrite: 0.286, usdPerMTokOut: 2.375 }, verified: true, note: "联网搜索由上游另计" },
  { modelId: "gemini-3.8-flash", pricing: { kind: "chat", usdPerMTokIn: 1.425, usdPerMTokCacheRead: 0.1425, usdPerMTokCacheWrite: 1.425, usdPerMTokOut: 7.125 }, verified: true, note: "按公开标准价及常规 95 折计算，12 月介绍价在 Evolink 账户侧生效" },
]

const BY_ID = new Map(PRICING_REGISTRY.map((e) => [e.modelId, e]))

/// 查一个模型的定价条目。没登记就返回 undefined —— 调用方必须显式处理,
/// **不要兜底成 0**:悄悄免费比报错难查得多
export function pricingEntry(modelId: string): PricingEntry | undefined {
  return BY_ID.get(modelId)
}

// ── 覆盖键 ──
// 形状:model.<规范id>.<字段路径> / fx.usdToCny / markup.<video|image|text>
// 字段路径可以带一层档位,如 model.seedance-2.5-ref.usdPerSecond.4k。
// 和 PromptOverride 一样是「一个字符串键 → 一个值」,管理页照着注册表渲染。

export const CONFIG_KEYS = {
  signupCredits: "signup.credits",
  usdToCny: "fx.usdToCny",
  markupVideo: "markup.video",
  markupImage: "markup.image",
  markupText: "markup.text",
} as const

/// 某个模型某个字段(可含档位)的覆盖键
export function modelPriceKey(modelId: string, field: string): string {
  return `model.${modelId}.${field}`
}

/// 一个定价条目上「可以被改价」的字段(管理页据此渲染输入框)
export function priceFields(pricing: ModelPricing): { field: string; label: string; value: number }[] {
  switch (pricing.kind) {
    case "video":
      return [
        ...Object.entries(pricing.usdPerSecond).map(([quality, value]) => ({
          field: `usdPerSecond.${quality}`,
          label: `${quality} 每输出秒(美元)`,
          value,
        })),
        ...Object.entries(pricing.videoRef?.usdPerSecond ?? {}).map(([quality, value]) => ({
          field: `usdPerSecondWithVideoRef.${quality}`,
          label: `${quality} 有视频参考每计费秒`,
          value,
        })),
      ]
    case "image":
      return [
        ...Object.entries(pricing.usdPerImage).map(([tier, value]) => ({
          field: `usdPerImage.${tier}`,
          label: `${tier} 每张(美元)`,
          value,
        })),
        ...(pricing.usdPerRefImage === undefined ? [] : [{
          field: "usdPerRefImage", label: "每张参考图(美元)", value: pricing.usdPerRefImage,
        }]),
      ]
    case "chat":
      return [
        { field: "usdPerMTokIn", label: "输入 · 未命中 / 百万(美元)", value: pricing.usdPerMTokIn },
        { field: "usdPerMTokCacheRead", label: "输入 · 缓存命中 / 百万", value: pricing.usdPerMTokCacheRead },
        { field: "usdPerMTokCacheWrite", label: "输入 · 写缓存 / 百万", value: pricing.usdPerMTokCacheWrite },
        { field: "usdPerMTokOut", label: "输出 / 百万", value: pricing.usdPerMTokOut },
      ]
  }
}
