// 模型注册表:节点配置里存「规范模型 ID」,执行时按当前供应商解析成真实模型 ID。
// 多供应商扩展 = ①ProviderName 加成员 + ②给条目的 providers 多填一列(该供应商的真实 ID)
// + ③写一个 ProviderAdapter(lib/ai/providers)并注册;供应商切换由 AI_PROVIDER env 决定。
// 节点、画布、引擎、Agent、已存的图全都不用动——这就是维护这套映射 + 适配器层的意义。

/// 已接入的供应商标识。新增供应商 = 这里加一个成员 + 写一个 ProviderAdapter(lib/ai/providers)
/// + 给相关模型条目的 providers 映射补该供应商的真实 ID。
export type ProviderName = "evolink"

/// 全部已知供应商名(运行时校验 AI_PROVIDER env 用;与 ProviderName 联合保持同步)
const KNOWN_PROVIDERS: readonly ProviderName[] = ["evolink"]

export type ModelCapability = "chat" | "image" | "video"

/// 生视频子类型:图(首/尾帧)生视频 vs 参考图生视频。两类语义/端口不同,拆成两个节点,
/// 各自的模型下拉按此过滤(见 videoModelOptions)。仅 capability=video 的条目需要。
export type VideoKind = "i2v" | "ref"

/// 聊天模型的「思考」能力(仅 capability=chat):
///   optional — 支持思考且思考内容可见,可开可关(DeepSeek V4:thinking 参数,默认开)
///   none     — 无可见思考内容(GPT 系只返回 token 计数;Gemini/Claude 需换端点,暂不接)
/// 决定聊天页是否显示「深度思考」开关,以及后端是否下发 thinking 参数。
export type ChatReasoning = "optional" | "none"

/// 聊天模型的「模型族」= 走哪种原生 API/SDK(仅 capability=chat):
///   openai    — OpenAI 兼容 /v1/chat/completions(GPT、DeepSeek、Gemini-flash 兼容口)
///   anthropic — Claude 原生 /v1/messages(@ai-sdk/anthropic)
///   google    — Gemini 原生 /v1beta generateContent(@ai-sdk/google)
/// 供应商适配器据此分派到对应 SDK。缺省视为 openai。
export type ChatFamily = "openai" | "anthropic" | "google"

export type ModelEntry = {
  /// 规范 ID:节点 config 里存的值,跨供应商稳定
  id: string
  /// 下拉框显示名
  label: string
  capability: ModelCapability
  /// 生视频子类型(仅 video 条目):区分首尾帧生视频与参考图生视频
  videoKind?: VideoKind
  /// 生视频时长约束(秒,仅 video 条目):[min, max]。Seedance 4-15;Kling O3 3-15。
  /// 节点据此按模型钳制时长(缺省视为 [4, 15])。
  durationRange?: [number, number]
  /// 聊天模型的思考能力(缺省视为 none)
  reasoning?: ChatReasoning
  /// 聊天模型族:决定用哪个原生 SDK(缺省 openai 兼容)
  family?: ChatFamily
  /// 聊天模型是否支持图片输入(视觉);决定 Agent 是否附节点图片/视频关键帧
  vision?: boolean
  /// 聊天模型是否支持**视频**输入(整段视频直接进模型,不是抽帧)。
  /// 只有走原生端点的 Gemini(family=google)行:视频要经 Gemini 的 inlineData,
  /// OpenAI 兼容口没有这个通道——所以 gemini-3.5-flash(family=openai)是 false。
  videoInput?: boolean
  /// 聊天模型是否支持**原生联网搜索**。2026-08-07 实测,结论比一开始想的窄:
  /// **只有 Gemini 原生族(family=google)可用** —— 它的 Google Search grounding 是
  /// 无状态的,搜索只是普通 generateContent 上的一个工具。
  /// GPT / DeepSeek 的 web_search 只在 /v1/responses 上有,而那条口跑不了多轮历史:
  /// Evolink 会把请求路由到多个上游 Azure 实例,服务端 item id 只在创建它的实例上有效
  /// (踩了三次 400,详见 lib/ai/providers/evolink.ts 里那段说明)。
  /// Anthropic 的 web_search 被网关直接 400。
  /// **别凭印象填这个字段** —— 网关支持哪些是它的行为,只能实测。
  webSearch?: boolean
  /// 视频模型能选哪些分辨率(**各家取值不同,不能共用一份常量**)。
  /// 缺省 = 480p/720p/1080p(Seedance / Kling 那套)。UI 的下拉直接读这里 ——
  /// 摆一个这个模型不认的档位就是在骗用户(网关虽然会兜着映射,但界面不该说假话)
  videoQualities?: string[]
  /// 视频模型的默认分辨率(必须在 videoQualities 里)
  defaultVideoQuality?: string
  /// 这个视频模型**必须**有一段参考视频(不只是图片)。目前没有模型用它 ——
  /// 机制留着:接 kling-o3-reference-to-video 这类「video_url 必填」的变体时,
  /// UI 要能在按钮上就拦住,而不是等供应商回一句看不懂的报错
  needsVideoRef?: boolean
  /// 参考图上限(image_urls 的最大条数)。各家差很多:Seedance 首帧只收 2 张、
  /// Kling 7 张、Seedance ref / MiniMax 9 张 —— 超了整条请求会被拒,不是静默截断
  maxRefImages?: number
  /// 视频模型能选哪些画幅。缺省 = 16:9 / 9:16 / 1:1(保守集,各家都吃)。
  /// 只在**文档明确支持**时才放宽 —— 多给一个模型不认的画幅,生成时才报错更糟
  videoAspectRatios?: string[]
  /// 视频模型支不支持「生成音频」。false = UI 不显示那个喇叭开关,
  /// 请求体也不带 generate_audio(MiniMax H3 的字段表里根本没有它,硬塞会被拒)
  videoAudio?: boolean
  /// 一句话卖点(模型下拉的富展示,可选)
  description?: string
  /// 预估生成耗时(如 "2min",模型下拉右侧徽标,可选)
  eta?: string
  /// 供应商 → 该供应商的真实模型 ID
  providers: Partial<Record<ProviderName, string>>
}

/// 每个能力的第一条 = 该能力的默认模型
export const MODEL_REGISTRY: ModelEntry[] = [
  // ── 文本(chat completions,OpenAI 兼容)──
  // OpenAI 族(OpenAI 兼容口):GPT 无可见思考;DeepSeek 思考内容走 reasoning_content 可见可关
  // 下过的型号别再加回来:gpt-5.1(被 5.6 取代)、deepseek-v4-pro(Evolink 明确回
  // 「Codex integration 要到 2026 年 8 月初才有」,即不支持 Responses,也就没法联网)。
  { id: "gpt-5.6", label: "GPT-5.6", capability: "chat", family: "openai", reasoning: "none", vision: true, providers: { evolink: "gpt-5.6-sol" } },
  { id: "deepseek-v4-flash", label: "DeepSeek V4 Flash", capability: "chat", family: "openai", reasoning: "optional", vision: false, providers: { evolink: "deepseek-v4-flash" } },
  { id: "gemini-3.5-flash", label: "Gemini 3.5 Flash", capability: "chat", family: "openai", reasoning: "none", vision: true, providers: { evolink: "gemini-3.5-flash" } },
  // Anthropic 族(Claude 原生 /v1/messages):extended thinking。
  // webSearch 一律 false —— Anthropic 的 web_search 被 Evolink 直接 400(实测)
  { id: "claude-opus-5", label: "Claude Opus 5", capability: "chat", family: "anthropic", reasoning: "optional", vision: true, providers: { evolink: "claude-opus-5" } },
  { id: "claude-sonnet-5", label: "Claude Sonnet 5", capability: "chat", family: "anthropic", reasoning: "optional", vision: true, providers: { evolink: "claude-sonnet-5" } },
  // Google 族(Gemini 原生 /v1beta):thinkingConfig
  { id: "gemini-3.1-pro", label: "Gemini 3.1 Pro", capability: "chat", family: "google", reasoning: "optional", vision: true, videoInput: true, webSearch: true, description: "能直接读整段视频(画面+音轨)", providers: { evolink: "gemini-3.1-pro-preview" } },

  // ── 生图 ── 同端点 /v1/images/generations 靠 model 区分。画质档(1K/2K/4K)的请求字段
  //   随模型不同:gpt-image-2 用 resolution(其 quality=low/med/high 另一轴);
  //   nano-banana-pro(Gemini 3 Pro)用 quality。字段映射在网关 createImageTask 内按 model 决定。
  { id: "gpt-image-2", label: "GPT Image 2", capability: "image", description: "OpenAI 生图,指令跟随强", providers: { evolink: "gpt-image-2" } },
  { id: "nano-banana-pro", label: "Nano Banana Pro", capability: "image", description: "Gemini 3 Pro 生图,画质/质感强", providers: { evolink: "gemini-3-pro-image-preview" } },
  // { id: "seedream-4.5", label: "即梦 Seedream 4.5", capability: "image", providers: { evolink: "doubao-seedream-4.5" } },

  // ── 生视频 ── 同一 /v1/videos/generations 端点靠 model 区分。i2v:image_urls 按位置定义帧
  //   (1 张=首帧,2 张=首帧+尾帧);ref:image_urls 是参考图(指导主体/风格)。不同 ref 模型的提示词
  //   时长约束不同(见 durationRange)。提示词里的参考图引用(Seedance @image片N / Kling <<<image_N>>>)
  //   写在内容 refTag 里、编译进提示词原样下发,节点不做拼接,故无需模型级语法元数据。
  //   注:Kling O3 用 image-to-video 端点,其 image_urls 是「参考图(非首/尾帧,风格/场景/元素参考)」,
  //   语义上就是参考图生视频,故归为 videoKind=ref。
  // 以下参数**逐条对过 Evolink 文档**(2026-08-07),别凭印象改 —— 三个模型没有一个参数集相同。
  // seedance-2.0-image-to-video(首尾帧)已按产品决定下掉,连带 media-node 里的「首尾帧」模式
  // 也禁掉了 —— 留着一个没有可选模型的模式,就是个能点开的空下拉。
  // seedance-2.0-reference-to-video:图 ≤9 / 视频 ≤3 / 音频 ≤3;**至少要有一张图或一段视频**
  //(光给音频不算 —— 文档明确说 audio 不能单独提供)
  { id: "seedance-ref", label: "Seedance 2.0", capability: "video", videoKind: "ref", durationRange: [4, 15], videoQualities: ["480p", "720p", "1080p", "4k"], defaultVideoQuality: "720p", videoAspectRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "adaptive"], videoAudio: true, maxRefImages: 9, description: "参考图锁形象,最强通用视频模型", eta: "2min", providers: { evolink: "seedance-2.0-reference-to-video" } },
  // Kling 的参考模型用 **kling-o3-image-to-video**(产品确认。另一个 reference-to-video
  // 变体要求 video_url 必填,不是这儿要的东西)。它认 <<<image_N>>> 锚定,别照搬
  // reference-to-video 的 <<<element_N>>>。quality **没有 480p**;音频走它自己的
  // sound:"on"/"off" 而不是 generate_audio,我们没接那个字段,所以 videoAudio=false ——
  // 不摆一个按了没用的开关。
  { id: "kling-o3-ref", label: "Kling O3", capability: "video", videoKind: "ref", durationRange: [3, 15], videoQualities: ["720p", "1080p", "4k"], defaultVideoQuality: "720p", videoAspectRatios: ["16:9", "9:16", "1:1"], videoAudio: false, maxRefImages: 7, description: "参考图生视频,风格化表现强", eta: "3min", providers: { evolink: "kling-o3-image-to-video" } },
  // Seedance 2.5:**最长 30 秒**、参考图上限 30 张。注意分辨率反而比 2.0 **窄**
  //(只有 480p/720p,没有 1080p 和 4k)—— 别以为版本高参数就一定更宽。
  // 它的锚定语法按官方文档是 @imageN(见 lib/script/refs.ts 里那段说明)。
  { id: "seedance-2.5-ref", label: "Seedance 2.5", capability: "video", videoKind: "ref", durationRange: [4, 30], videoQualities: ["480p", "720p"], defaultVideoQuality: "720p", videoAspectRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "adaptive"], videoAudio: true, maxRefImages: 30, description: "最长 30 秒,参考素材可到 30 张", eta: "4min", providers: { evolink: "seedance-2.5-reference-to-video" } },
  // MiniMax H3:和 Seedance 同端点、同配额(图 ≤9 / 视频 ≤3 / 音频 ≤3 / 合计 ≤12),
  // 但**提示词里的参考写法不同** —— 它认正文里的「Image 1」,不认 @图片N(见 lib/script/refs.ts)。
  { id: "minimax-h3-ref", label: "MiniMax H3", capability: "video", videoKind: "ref", durationRange: [4, 15], videoQualities: ["768p", "2k"], defaultVideoQuality: "768p", videoAudio: false, videoAspectRatios: ["16:9", "9:16", "1:1", "21:9", "4:3", "3:4", "adaptive"], maxRefImages: 9, description: "参考图生视频,人物与运动自然", eta: "3min", providers: { evolink: "minimax-h3-reference-to-video" } },
]

/// 当前供应商:由 AI_PROVIDER env 决定(未设/未知回落默认)。返回的是「名字」——
/// 模型 ID 解析、任务网关、流式 LLM 三者都据此选同一供应商,保持自洽。
/// 具体适配器(gateway/languageModel)在服务端的 lib/ai/providers 里按此名选取,
/// 本函数保持客户端安全(不引服务端适配器/ai SDK)。
export function activeProvider(): ProviderName {
  const configured = process.env.AI_PROVIDER
  return (KNOWN_PROVIDERS as readonly string[]).includes(configured ?? "")
    ? (configured as ProviderName)
    : KNOWN_PROVIDERS[0]
}

/// 某能力的下拉选项(注册表的投影,供节点 configFields 使用)
export function modelOptions(capability: ModelCapability) {
  return MODEL_REGISTRY.filter((m) => m.capability === capability).map((m) => ({
    value: m.id,
    label: m.label,
  }))
}

/// 能直接吃整段视频的聊天模型(视频拆解节点的模型下拉只列这些)。
/// 空数组意味着当前供应商没有可用的视频输入模型——调用方要给出明确提示,别静默降级。
export function videoInputModelOptions() {
  return MODEL_REGISTRY.filter((m) => m.capability === "chat" && m.videoInput).map((m) => ({
    value: m.id,
    label: m.label,
    description: m.description,
  }))
}

/// 某聊天模型是否支持视频输入;未知/非 chat 视为 false
export function chatModelVideoInput(canonicalId: unknown): boolean {
  const entry =
    typeof canonicalId === "string"
      ? MODEL_REGISTRY.find((m) => m.capability === "chat" && m.id === canonicalId)
      : undefined
  return entry?.videoInput ?? false
}

/// 某聊天模型是否支持图片输入(视觉);未知/非 chat 视为 false。
/// Agent 引用节点时据此决定:附输出图 / 抽视频关键帧(视觉模型),还是仅文本快照。
export function chatModelVision(canonicalId: unknown): boolean {
  const entry =
    typeof canonicalId === "string"
      ? MODEL_REGISTRY.find((m) => m.capability === "chat" && m.id === canonicalId)
      : undefined
  return entry?.vision ?? false
}

/// 某聊天模型支不支持原生联网搜索;未知/非 chat 一律 false。
/// **两条不同的路**(见 lib/ai/providers/evolink.ts):family=openai 走 /v1/responses 的
/// web_search 工具;family=google 走原生 /v1beta 的 Google Search grounding。
export function chatModelWebSearch(canonicalId: unknown): boolean {
  const entry =
    typeof canonicalId === "string"
      ? MODEL_REGISTRY.find((m) => m.capability === "chat" && m.id === canonicalId)
      : undefined
  return entry?.webSearch ?? false
}

/// 某聊天模型的展示名(规范 ID → label);未知则回落到 id 本身。
/// 用户可见文案里别直接印规范 ID —— 那是内部标识
export function chatModelLabel(canonicalId: unknown): string {
  const entry =
    typeof canonicalId === "string"
      ? MODEL_REGISTRY.find((m) => m.capability === "chat" && m.id === canonicalId)
      : undefined
  return entry?.label ?? (typeof canonicalId === "string" ? canonicalId : "未知模型")
}

/// 任意能力的模型显示名(规范 ID → 中文标签)。流水、账单这些跨能力的地方用它,
/// 别用 chatModelLabel —— 那个只认 chat,拿它渲染视频模型会原样吐出 id
export function modelLabel(canonicalId: unknown): string {
  const entry =
    typeof canonicalId === "string" ? MODEL_REGISTRY.find((m) => m.id === canonicalId) : undefined
  return entry?.label ?? (typeof canonicalId === "string" ? canonicalId : "未知模型")
}

/// 某聊天模型的思考能力(规范 ID → optional/none);未知/非 chat 一律 none
export function chatModelReasoning(canonicalId: unknown): ChatReasoning {
  const entry =
    typeof canonicalId === "string"
      ? MODEL_REGISTRY.find((m) => m.capability === "chat" && m.id === canonicalId)
      : undefined
  return entry?.reasoning ?? "none"
}

/// 解析聊天模型:规范 ID → { 供应商真实 ID, 模型族, 思考能力 }。
/// 未知/为空回落到第一条 chat 模型(默认)。供应商适配器据 family 分派 SDK。
export function resolveChatModel(canonicalId: unknown): {
  providerModelId: string
  family: ChatFamily
  reasoning: ChatReasoning
} {
  const provider = activeProvider()
  const entries = MODEL_REGISTRY.filter((m) => m.capability === "chat")
  const match =
    typeof canonicalId === "string" && canonicalId
      ? entries.find((m) => m.id === canonicalId)
      : undefined
  const entry = match ?? entries[0]
  const providerModelId = entry?.providers[provider]
  if (!providerModelId) {
    throw new Error(`模型注册表缺少 chat/${entry?.id} 在 ${provider} 的映射`)
  }
  return {
    providerModelId,
    family: entry.family ?? "openai",
    reasoning: entry.reasoning ?? "none",
  }
}

/// 生视频下拉选项,按子类型过滤:首尾帧节点只见 i2v 模型,参考图节点只见 ref 模型。
/// 这就是「拆成两个节点后各自管理模型」的落点。
export function videoModelOptions(kind: VideoKind) {
  return MODEL_REGISTRY.filter(
    (m) => m.capability === "video" && m.videoKind === kind,
  ).map((m) => ({ value: m.id, label: m.label, description: m.description, eta: m.eta }))
}

/// 某生视频模型的时长约束 [min,max](秒);未知/非 video 回落 [4,15]。节点据此钳制。
export function videoDurationRange(canonicalId: unknown): [number, number] {
  const entry =
    typeof canonicalId === "string"
      ? MODEL_REGISTRY.find((m) => m.capability === "video" && m.id === canonicalId)
      : undefined
  return entry?.durationRange ?? [4, 15]
}

const videoEntry = (canonicalId: unknown) =>
  typeof canonicalId === "string"
    ? MODEL_REGISTRY.find((m) => m.capability === "video" && m.id === canonicalId)
    : undefined

/// 该视频模型能选的分辨率档。缺省是 480p/720p/1080p(Seedance / Kling 那套)
export function videoQualities(canonicalId: unknown): string[] {
  return videoEntry(canonicalId)?.videoQualities ?? ["480p", "720p", "1080p"]
}

/// 该视频模型的默认分辨率。**顺带把非法值纠正过来** —— 换模型时节点上存的旧档位
/// (比如从 Seedance 的 720p 切到只认 768p/2k 的 MiniMax)不能继续显示
export function resolveVideoQuality(canonicalId: unknown, current?: string): string {
  const allowed = videoQualities(canonicalId)
  if (current && allowed.includes(current)) return current
  return videoEntry(canonicalId)?.defaultVideoQuality ?? allowed[1] ?? allowed[0]
}

/// 该视频模型能选的画幅。缺省是各家都吃的保守集
export function videoAspectRatios(canonicalId: unknown): string[] {
  return videoEntry(canonicalId)?.videoAspectRatios ?? ["16:9", "9:16", "1:1"]
}

/// 换模型时纠正非法画幅(同 resolveVideoQuality 的道理)
export function resolveVideoAspectRatio(canonicalId: unknown, current?: string): string {
  const allowed = videoAspectRatios(canonicalId)
  return current && allowed.includes(current) ? current : (allowed[0] ?? "16:9")
}

/// 这个视频模型是不是**必须**有参考素材(图/视频/音频至少一个)。
/// reference-to-video 类模型只给文字会被供应商拒(MiniMax H3 的文档写明了这条约束),
/// 与其让用户点了才收到一句看不懂的报错,不如在按钮上就不让点
export function videoNeedsReference(canonicalId: unknown): boolean {
  return videoEntry(canonicalId)?.videoKind === "ref"
}

/// 这个视频模型是不是必须有一段参考视频(缺省不需要)
export function videoNeedsVideoRef(canonicalId: unknown): boolean {
  return videoEntry(canonicalId)?.needsVideoRef ?? false
}

/// 该视频模型的参考图上限(缺省 9)
export function videoMaxRefImages(canonicalId: unknown): number {
  return videoEntry(canonicalId)?.maxRefImages ?? 9
}

/// 该视频模型支不支持生成音频(缺省支持)
export function videoSupportsAudio(canonicalId: unknown): boolean {
  return videoEntry(canonicalId)?.videoAudio ?? true
}

/// 供应商真实模型 ID → 我们的规范 ID(resolveModelId 的反向)。
/// 计费要用:网关拿到的是供应商 ID,而价目表按**规范 ID** 建索引 ——
/// 定价是我们的商业事实,不能挂在会换的供应商 ID 上(Kling 那个换过两次)。
/// 认不出就返回 undefined,让调用方显式处理(悄悄兜底成免费比报错难查得多)。
export function canonicalFromProviderId(
  capability: ModelCapability,
  providerId: string,
): string | undefined {
  const provider = activeProvider()
  return MODEL_REGISTRY.find(
    (m) => m.capability === capability && m.providers[provider] === providerId,
  )?.id
}

/// 规范 ID → 当前供应商的真实模型 ID;未知/为空回落该能力的默认模型
export function resolveModelId(
  capability: ModelCapability,
  canonicalId: unknown,
): string {
  const provider = activeProvider()
  const entries = MODEL_REGISTRY.filter((m) => m.capability === capability)
  const match =
    typeof canonicalId === "string" && canonicalId
      ? entries.find((m) => m.id === canonicalId)
      : undefined
  const entry = match ?? entries[0]
  const resolved = entry?.providers[provider]
  if (!resolved) {
    throw new Error(`模型注册表缺少 ${capability}/${entry?.id} 在 ${provider} 的映射`)
  }
  return resolved
}
