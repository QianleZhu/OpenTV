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
// ## 文本为什么不计费
// 产品的成本纪律是「剧本阶段免费,反复改到满意再往下走」(见 CLAUDE.md),
// 闸门卡在「即将花更多钱」之前。对聊天计费 = 给我们最希望用户多做的那件事装计价器,
// 而文本占总成本不到 1%。所以文本单价照记(内部成本核算、防滥用),但 markup.text = 0,
// 扣费恒为 0。
//
// ## 这些数字从哪来
// 2026-08-10 抄自供应商公开定价页与各模型费率卡。**会漂**,所以线上真正生效的是
// PricingOverride 表(lib/pricing/store.ts),这里只是代码默认值 —— 和 PromptOverride 同一套路子:
// 改价立即生效,不用发版。

import type { ModelCapability } from "@/lib/ai/model-registry"

/// 1 积分值多少人民币。改这个等于改所有价格,基本不该动
export const CREDIT_CNY = 0.01

/// 全局旋钮。都能被 PricingOverride 覆盖(键见 CONFIG_KEYS)
export const PRICING_CONFIG = {
  /// 美元兑人民币。**往保守了设**:汇率反向跑动会直接吃掉毛利
  usdToCny: 7.2,
  /// 售价 ÷ 我们的上游成本。倍率里包含的不只是利润:
  /// 失败重试 3 次(上游按次收)、OSS 转存与存储、轮询与渲染,都摊在这儿
  markup: {
    video: 1.5,
    image: 2.0,
    /// 0 = 不计费(不是「免费送」,是压根不进扣费流程)
    text: 0,
  },
} as const

export type PricingKind = Extract<ModelCapability, "chat" | "image" | "video">

/// 视频:按输出秒计价
export type VideoPricing = {
  kind: "video"
  usdPerSecond: number
  /// 画质档对单价的倍数。⚠️ **默认全 1.0 是「尚未核实」,不是「确认过一样」** ——
  /// 供应商定价页只给一个 $/秒,没说 4k 和 480p 是不是同价(直觉上不可能同价)。
  /// 拿到费率卡后把真实倍数填进来,否则用户跑 4k 我们可能是亏的
  qualityMultiplier?: Record<string, number>
}

/// 图片:按张计价
export type ImagePricing = {
  kind: "image"
  /// 默认档(不显式指定 quality/resolution 时)的每张价格。
  /// 今天两个生图调用点(lib/script/asset-image.ts、lib/workflow/image.ts)都只传 size,
  /// 不传 quality/resolution,所以走的就是这一档
  usdPerImage: number
  /// 显式指定档位时的每张价格。等我们真的开始下发档位再填
  usdByTier?: Record<string, number>
}

/// 文本:按 token 计价(只记成本,不扣积分)
export type TextPricing = {
  kind: "chat"
  usdPerMTokIn: number
  usdPerMTokOut: number
}

export type ModelPricing = VideoPricing | ImagePricing | TextPricing

export type PricingEntry = {
  /// 规范模型 id(lib/ai/model-registry.ts 的 id)。**不用供应商 id** ——
  /// 定价是我们的商业事实,而供应商 id 会换(Kling 那个换过两次)
  modelId: string
  pricing: ModelPricing
  /// 数字是不是核实过。false 的会在管理页标出来,提醒去费率卡上核对
  verified: boolean
  /// 出处 / 存疑点,展示在管理页
  note?: string
}

export const PRICING_REGISTRY: PricingEntry[] = [
  // ── 视频 ──(定价页 2026-08-10 直接给出 $/秒)
  {
    modelId: "seedance-ref",
    pricing: { kind: "video", usdPerSecond: 0.057 },
    verified: true,
    note: "定价页 2026-08-10。画质档倍数未知",
  },
  {
    modelId: "seedance-2.5-ref",
    pricing: { kind: "video", usdPerSecond: 0.085 },
    verified: true,
    note: "定价页 2026-08-10。只有 480p/720p 两档,倍数差异应该不大",
  },
  {
    modelId: "minimax-h3-ref",
    pricing: { kind: "video", usdPerSecond: 0.076 },
    verified: true,
    note: "定价页 2026-08-10(官方 $0.080,此处 −5%)",
  },
  {
    modelId: "kling-o3-ref",
    pricing: { kind: "video", usdPerSecond: 0.08 },
    verified: false,
    note: "定价页上给的是 kling-o3-text-to-video;我们用的是 image-to-video 端点,**未核实**",
  },

  // ── 图片 ──
  {
    modelId: "gpt-image-2",
    pricing: {
      kind: "image",
      usdPerImage: 0.015,
      // 费率卡:低画质 ≈ 中等的 0.11 倍,高画质 ≈ 4 倍。等我们开始下发档位再启用
      usdByTier: { low: 0.0017, medium: 0.015, high: 0.06 },
    },
    verified: true,
    note: "费率卡 2026-08-10:1K 默认档约 $0.015/张(按 token 计,随尺寸/质量浮动)",
  },
  {
    modelId: "nano-banana-pro",
    pricing: { kind: "image", usdPerImage: 0.12, usdByTier: { "1K": 0.12, "2K": 0.12, "4K": 0.216 } },
    verified: false,
    note: "Google 官方 $0.134(1K-2K)/ $0.24(4K),此处按平台惯例约 −10% 估;**未核实**",
  },

  // ── 文本 ──(markup.text = 0,这些数字只用于内部成本核算,不扣用户积分)
  { modelId: "gpt-5.6", pricing: { kind: "chat", usdPerMTokIn: 1.25, usdPerMTokOut: 10 }, verified: false, note: "未核实" },
  { modelId: "claude-opus-5", pricing: { kind: "chat", usdPerMTokIn: 5, usdPerMTokOut: 25 }, verified: false, note: "未核实" },
  { modelId: "claude-sonnet-5", pricing: { kind: "chat", usdPerMTokIn: 3, usdPerMTokOut: 15 }, verified: false, note: "未核实" },
  { modelId: "gemini-3.1-pro", pricing: { kind: "chat", usdPerMTokIn: 1.25, usdPerMTokOut: 10 }, verified: false, note: "未核实" },
  { modelId: "gemini-3.5-flash", pricing: { kind: "chat", usdPerMTokIn: 0.3, usdPerMTokOut: 2.5 }, verified: false, note: "未核实" },
  { modelId: "deepseek-v4-flash", pricing: { kind: "chat", usdPerMTokIn: 0.28, usdPerMTokOut: 0.42 }, verified: false, note: "未核实" },
]

const BY_ID = new Map(PRICING_REGISTRY.map((e) => [e.modelId, e]))

/// 查一个模型的定价条目。没登记就返回 undefined —— 调用方必须显式处理,
/// **不要兜底成 0**:悄悄免费比报错难查得多
export function pricingEntry(modelId: string): PricingEntry | undefined {
  return BY_ID.get(modelId)
}

// ── 覆盖键 ──
// 形状:model.<规范id>.<字段> / fx.usdToCny / markup.<video|image|text>
// 和 PromptOverride 一样是「一个字符串键 → 一个值」,管理页照着注册表渲染。

export const CONFIG_KEYS = {
  usdToCny: "fx.usdToCny",
  markupVideo: "markup.video",
  markupImage: "markup.image",
  markupText: "markup.text",
} as const

/// 某个模型某个字段的覆盖键
export function modelPriceKey(modelId: string, field: string): string {
  return `model.${modelId}.${field}`
}

/// 一个定价条目上「可以被改价」的字段(管理页据此渲染输入框)
export function priceFields(pricing: ModelPricing): { field: string; label: string; value: number }[] {
  switch (pricing.kind) {
    case "video":
      return [{ field: "usdPerSecond", label: "每秒(美元)", value: pricing.usdPerSecond }]
    case "image":
      return [{ field: "usdPerImage", label: "每张(美元)", value: pricing.usdPerImage }]
    case "chat":
      return [
        { field: "usdPerMTokIn", label: "输入 / 百万 token(美元)", value: pricing.usdPerMTokIn },
        { field: "usdPerMTokOut", label: "输出 / 百万 token(美元)", value: pricing.usdPerMTokOut },
      ]
  }
}
