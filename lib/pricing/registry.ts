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
// ## 文本也计费(2026-08-10 改的,原来是免费)
// 原来免费的理由是「文本占总成本不到 1%」+「别给最希望用户多做的事装计价器」。
// 第一条在核实真实单价后**被推翻了**,所以决定改成一并计费:三类调用都进积分,
// 用户看到的是一个统一的余额,而不是「有些花钱有些不花钱」。
//
// ⚠️ 「文本只占总成本 1%」是错的(2026-08-10 核实真实单价后修正)。
// 按「一轮重度 Agent 会话累计 50 万输入 + 5 万输出」估算上游成本:
//     gpt-5.6          $3.60      ← 比一条 15 秒 720p Seedance 2.0($2.99)还贵
//     claude-opus-5    $3.56
//     claude-sonnet-5  $1.35
//     gemini-3.5-flash $1.08
//     deepseek-v4-flash $0.09     ← 比 gpt-5.6 便宜 40 倍
// (缓存命中会把实际值拉低,所以这是上界;但量级结论不变。)
//
// 也就是说:文本不是「便宜」,只是**单价看起来小**。敞口集中在 gpt-5.6 / claude-opus-5,
// 而工作流的文字模型是节目级设定(Workflow.chatModel),用户可以自己选贵的那个 ——
// 现在计费了,这个选择的代价会直接出现在他自己的账单上,不必再额外做风控。
//
// ⚠️ 文本是**后置结算**(token 数只有调用完才知道),所以它和图片/视频不同:
// 挡不住「余额刚好见底的最后一轮」。细节见 lib/credits/billed-model.ts 的头注。
//
// ## 口径:一律按**公开价**记成本,账号折扣留作毛利(产品决定,2026-08-10)
// 同一个模型页,登录与否读到的价不一样 —— 底下那句 "Logged-in users can view grouped
// live pricing in the console" 是认真的。实测 Seedance 2.0 我们账号每档整齐地便宜
// **22/27 = 18.52%**(720p:公开 13.5 cr / $0.199,账号 11 cr / $0.162)。
//
// **表里一律填公开价。** 理由:① 折扣是账号级的、随时可能变,把售价绑在它上面等于
// 把定价交给供应商的促销日历;② 四个模型统一口径,不用逐个去分辨哪个有折扣;
// ③ 折扣带来的差额直接变成毛利缓冲(Seedance 2.0 实际是 1.5 ÷ 0.8148 ≈ **1.84 倍**成本)。
// 所以**别再拿登录态的数字来「修正」这张表** —— 那不是错,是策略。
//
// ## ⚠️ 取价踩过两次坑,都是「拿错了那一行」
// 一张费率卡上有 **MODE 页签(T2V / I2V / R2V / Video Edit)× 画质档 × 有无视频输入**,
// 十几行价格。取错行不会报错,只会安静地算错钱。已经错过两次:
//   ① 拿了定价页首屏那个「from $0.057」—— 那是**最便宜那一行**(480p + 视频输入口径),
//      不是我们用的那行。按它收,一条 15 秒 4K 要倒贴一百块。
//   ② 换成费率卡之后又拿了 **T2V/I2V** 那张表($0.199/秒)—— 我们走的是 **R2V**,
//      真实是 $0.162/秒,把每档都标高了约 21%。
//
// **认准这一行**:MODE = 我们实际调的那个端点,且「**no video input**」(我们传的是参考图),
// 计价口径 /output sec。四个视频模型在产品里都是参考图生视频
// (Seedance/MiniMax 走 reference-to-video,Kling 走 image-to-video)。
//
// ## ⚠️ 画质档必须逐档列价,不能用「均价 × 系数」
//   · Seedance 2.0 R2V:480p $0.076 → 4K $0.825,**差 11 倍**
//   · Kling O3:720p $0.080 → 4K $0.398,差 5 倍
//
// ## 这些数字从哪来
// 2026-08-10 抄自各模型的费率卡。**会漂**,所以线上真正生效的是 PricingOverride 表
// (lib/pricing/store.ts),这里只是代码默认值 —— 和 PromptOverride 同一套路子:
// 改价立即生效,不用发版。verified: false 的是还没在卡片上逐行核对过的,管理页会标红。

import type { ModelCapability } from "@/lib/ai/model-registry"

/// 1 积分值多少人民币。改这个等于改所有价格,基本不该动
export const CREDIT_CNY = 0.01

/// 全局旋钮。都能被 PricingOverride 覆盖(键见 CONFIG_KEYS)
export const PRICING_CONFIG = {
  /// 新用户赠送多少积分(第一次要花钱之前自动发一次)。
  /// 密钥改成全站一把之后余额从 0 开始,不送的话新人一次生成都跑不了。
  /// 2000 分 = ¥20 ≈ 90 张图,或者半条 15 秒 720p 视频 —— 够看清产品长什么样。
  /// 设 0 = 不送,只能等管理员手动发。
  signupCredits: 2000,
  /// 美元兑人民币。**往保守了设**:汇率反向跑动会直接吃掉毛利
  usdToCny: 7.2,
  /// 售价 ÷ 我们的上游成本。倍率里包含的不只是利润:
  /// 失败重试 3 次(上游按次收)、OSS 转存与存储、轮询与渲染,都摊在这儿
  markup: {
    video: 1.5,
    image: 2.0,
    /// 文本也计费(2026-08-10 产品决定,原来是 0)。取 1.5 而不是图片的 2.0:
    /// 贵模型一轮重度会话的绝对金额和一条视频同量级($3.60 vs $2.99),
    /// 属于「大额」那一类,倍率跟视频对齐更讲得通。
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
  /// 画质档 → 每秒美元(**带视频参考**时)。⚠️ 这一档的口径是 **input + output 秒**,
  /// 也就是参考视频本身的时长也要计费。
  ///
  /// **目前不用它扣费**,原因是扣费发生在提交任务时,那会儿我们不知道参考视频有多长
  /// (只有 URL)。去量一次时长要多一次网络往返,而算下来不值:
  ///   Seedance 2.0 720p、输出 15 秒 —— 按无视频参考价收 15×$0.162 = $2.43;
  ///   实际若参考视频 R 秒,成本是 (15+R)×$0.099。R≈9.5 秒时正好打平,
  ///   R 更短我们略赚、更长略亏,而产品把参考素材统一截到 15 秒(lib/media/trim.ts),
  ///   最坏情况 (15+15)×$0.099 = $2.97,在一单 ¥26 的售价里差 $0.54。
  /// 留着这份数据是为了将来真要精确计费时不用再查一遍卡片。
  usdPerSecondWithVideoRef?: Record<string, number>
  /// 参考图超过 freeCount 张之后,每多一张加钱(目前只有 MiniMax H3 这样收)
  extraImage?: { freeCount: number; usdEach: number }
}

/// 图片:按张计价,**每个档位一个单价**
export type ImagePricing = {
  kind: "image"
  /// 档位 → 每张美元
  usdPerImage: Record<string, number>
  /// 不显式指定档位时用哪一档。今天两个生图调用点都不传档位,走的就是这个
  defaultTier: string
}

/// 文本:按 token 计价,**输入分三档**。
///
/// ⚠️ 缓存命中比全价便宜约 **10 倍**(gpt-5.6:$4.50 → $0.45),而多轮对话每一轮都在
/// 重发历史,命中率很高。按全价收会系统性多收 —— 一轮 50 万输入的会话里若 40 万是命中,
/// 真实成本 $0.63,而全价算出来 $2.25,**多收 3.6 倍**。
/// AI SDK 的 usage 把 noCache / cacheRead / cacheWrite 拆开给了,所以照实分档算。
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

export const PRICING_REGISTRY: PricingEntry[] = [
  // ── 视频 ──(2026-08-10 逐个点开费率卡抄的,取「参考图生视频 / 输出秒」那一档)
  {
    modelId: "seedance-ref",
    pricing: {
      kind: "video",
      // R2V「图片/音频参考 · 输出秒」四行,公开价(口径说明见文件头「按公开价定价」)
      usdPerSecond: { "480p": 0.092, "720p": 0.199, "1080p": 0.496, "4k": 1.012 },
      // 同一张表的「视频参考」四行,口径是 input + output 秒
      usdPerSecondWithVideoRef: { "480p": 0.056, "720p": 0.121, "1080p": 0.302, "4k": 0.625 },
    },
    verified: true,
    note: "模型页 Standard 表「Reference-to-Video · 图片/音频参考 · 输出秒」,公开价。我们账号实际付 0.075/0.162/0.404/0.825(低 18.52%),差额是毛利,不下调售价",
  },
  {
    modelId: "seedance-2.5-ref",
    pricing: {
      kind: "video",
      usdPerSecond: { "480p": 0.136, "720p": 0.293 },
    },
    verified: true,
    note: "R2V「图片/音频参考 · 输出秒」逐行核对,公开价(口径见文件头)。只有 480p/720p 两档,和模型注册表一致",
  },
  {
    modelId: "minimax-h3-ref",
    pricing: {
      kind: "video",
      usdPerSecond: { "768p": 0.076, "2k": 0.123 },
      // 前 5 张参考图含在里面,第 6 张起每张 $0.038。我们最多允许 9 张 → 最多多花 $0.152
      extraImage: { freeCount: 5, usdEach: 0.038 },
    },
    verified: true,
    note: "R2V「图片/音频参考 · 输出秒」逐行核对,公开价(已含官方价 −5%)。卡片另注明:失败/过期/被拒的任务上游全额退款",
  },
  {
    modelId: "kling-o3-ref",
    pricing: {
      // 我们走 image-to-video 端点、且不开声音(注册表 videoAudio: false),所以取「no sound」三行。
      // 开声音会贵:720p+sound $0.106、1080p+sound $0.133(4K 不分有无声音)
      kind: "video",
      usdPerSecond: { "720p": 0.08, "1080p": 0.106, "4k": 0.398 },
    },
    verified: true,
    note: "I2V 页签逐行核对,公开价:model id 就是 kling-o3-image-to-video,价格与 T2V 同表。我们不开声音(注册表 videoAudio: false),取「no sound」三行",
  },

  // ── 图片 ──
  {
    modelId: "gpt-image-2",
    pricing: {
      kind: "image",
      // 它是按 token 计费的,单张价随尺寸/质量在 $0.0017–0.818 之间浮动。
      // 我们今天不下发档位,拿到的是 1K/中等质量那一档
      usdPerImage: { low: 0.0017, medium: 0.015, high: 0.06 },
      defaultTier: "medium",
    },
    verified: true,
    note: "费率卡 2026-08-10:1K 默认档约 $0.015/张。按 token 计费,低质≈中等的 0.11 倍、高质≈4 倍",
  },
  {
    modelId: "nano-banana-pro",
    pricing: {
      kind: "image",
      usdPerImage: { "1K": 0.126, "2K": 0.126, "4K": 0.224 },
      defaultTier: "1K",
    },
    verified: true,
    note: "费率卡 2026-08-10:1K/2K $0.126、4K $0.224。参考图另计 $0.0011/张(太小,没建模)",
  },

  // ── 文本 ──(markup.text = 0,不扣用户积分;这些数字用于成本核算与风险评估)
  //
  // ⚠️ 三件没建模的事,都会让实际成本**低于**这里算出来的:
  //   ① **长上下文阶梯**:超过阈值单价翻倍 —— gpt-5.6 >272K、gemini-3.1-pro >200K。
  //      这里填的是基础档,长会话会低估。
  //   ② Gemini 两个模型的**缓存写入价**费率卡没给,按全价算(保守方向)。
  // 缓存命中/写入已经分档建模了 —— AI SDK 的 usage 把 noCache/cacheRead/cacheWrite 拆开给。
  { modelId: "gpt-5.6", pricing: { kind: "chat", usdPerMTokIn: 4.5, usdPerMTokCacheRead: 0.45, usdPerMTokCacheWrite: 5.625, usdPerMTokOut: 27 }, verified: true, note: "≤272K 档(官方 $5/$30,此处 −10%)。>272K 档翻倍:$9/$40.5" },
  { modelId: "claude-opus-5", pricing: { kind: "chat", usdPerMTokIn: 4.75, usdPerMTokCacheRead: 0.475, usdPerMTokCacheWrite: 5.939, usdPerMTokOut: 23.75 }, verified: true, note: "官方 $5/$25,此处 −5%" },
  { modelId: "claude-sonnet-5", pricing: { kind: "chat", usdPerMTokIn: 1.8, usdPerMTokCacheRead: 0.181, usdPerMTokCacheWrite: 2.25, usdPerMTokOut: 9 }, verified: true, note: "官方 $3/$15,此处 −40%(折扣力度最大的一个)" },
  { modelId: "gemini-3.1-pro", pricing: { kind: "chat", usdPerMTokIn: 1.865, usdPerMTokCacheRead: 0.187, usdPerMTokCacheWrite: 1.865, usdPerMTokOut: 11.183 }, verified: true, note: "≤200K 档(官方 $2/$12)。>200K 档翻倍:$3.73/$16.774。费率卡没给缓存写入价,按全价算(保守)。联网搜索另计 $0.014/次" },
  { modelId: "gemini-3.5-flash", pricing: { kind: "chat", usdPerMTokIn: 1.35, usdPerMTokCacheRead: 0.136, usdPerMTokCacheWrite: 1.35, usdPerMTokOut: 8.1 }, verified: true, note: "官方 $1.5/$9,此处 −10%。费率卡没给缓存写入价,按全价算。**没有想象中便宜**:输出只比 Opus 5 低 3 倍" },
  { modelId: "deepseek-v4-flash", pricing: { kind: "chat", usdPerMTokIn: 0.148, usdPerMTokCacheRead: 0.03, usdPerMTokCacheWrite: 0.148, usdPerMTokOut: 0.295 }, verified: true, note: "全场最便宜:输出比 gpt-5.6 便宜 **91 倍**。要控文本成本就是它" },
]

const BY_ID = new Map(PRICING_REGISTRY.map((e) => [e.modelId, e]))

/// 查一个模型的定价条目。没登记就返回 undefined —— 调用方必须显式处理,
/// **不要兜底成 0**:悄悄免费比报错难查得多
export function pricingEntry(modelId: string): PricingEntry | undefined {
  return BY_ID.get(modelId)
}

// ── 覆盖键 ──
// 形状:model.<规范id>.<字段路径> / fx.usdToCny / markup.<video|image|text>
// 字段路径可以带一层档位,如 model.seedance-ref.usdPerSecond.4k。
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
      return Object.entries(pricing.usdPerSecond).map(([quality, value]) => ({
        field: `usdPerSecond.${quality}`,
        label: `${quality} 每秒(美元)`,
        value,
      }))
    case "image":
      return Object.entries(pricing.usdPerImage).map(([tier, value]) => ({
        field: `usdPerImage.${tier}`,
        label: `${tier} 每张(美元)`,
        value,
      }))
    case "chat":
      return [
        { field: "usdPerMTokIn", label: "输入 · 未命中 / 百万(美元)", value: pricing.usdPerMTokIn },
        { field: "usdPerMTokCacheRead", label: "输入 · 缓存命中 / 百万", value: pricing.usdPerMTokCacheRead },
        { field: "usdPerMTokCacheWrite", label: "输入 · 写缓存 / 百万", value: pricing.usdPerMTokCacheWrite },
        { field: "usdPerMTokOut", label: "输出 / 百万", value: pricing.usdPerMTokOut },
      ]
  }
}
