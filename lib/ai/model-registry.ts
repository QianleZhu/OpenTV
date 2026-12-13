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
///   optional — 界面可切换思考模式
///   none     — 使用供应商默认模式
/// 决定聊天页是否显示「深度思考」开关,以及后端是否下发 thinking 参数。
export type ChatReasoning = "optional" | "none"

/// 聊天模型的「模型族」= 走哪种原生 API/SDK(仅 capability=chat):
///   openai    — OpenAI 兼容 /v1/chat/completions(GPT、DeepSeek、Gemini-flash 兼容口)
///   google    — Gemini 原生 /v1beta generateContent(@ai-sdk/google)
/// 供应商适配器据此分派到对应 SDK。缺省视为 openai。
export type ChatFamily = "openai" | "google"

export type ModelEntry = {
  /// 规范 ID:节点 config 里存的值,跨供应商稳定
  id: string
  /// 下拉框显示名
  label: string
  capability: ModelCapability
  /// 生图输出档位，供画布和请求网关统一校正旧节点的分辨率
  imageResolutions?: readonly string[]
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
  /// 现有拆解链路经 Gemini 原生端点发送 inlineData。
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
  /// 视频参考路由的素材数量与单独音频输入能力。
  maxRefVideos?: number
  maxRefAudio?: number
  audioOnlyReference?: boolean
  /// 文生模式使用单独的上游路由，仍归到同一模型计费。
  textToVideoProviderId?: string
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

/// 模型注册表。每个能力的第一条是该能力默认模型。
export const MODEL_REGISTRY: ModelEntry[] = [
  // 对话默认走豆包。Gemini 原生端点分别用于联网和整段视频拆解。
  { id: "doubao-seed-2-1-lite", label: "豆包 Seed 2.1 Lite", capability: "chat", vision: true, providers: { evolink: "doubao-seed-2-1-lite" } },
  { id: "deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash", capability: "chat", reasoning: "optional", vision: true, providers: { evolink: "deepseek-v4.1-flash" } },
  { id: "glm-5.3-flash", label: "GLM-5.3 Flash", capability: "chat", vision: true, providers: { evolink: "glm-5.3-flash" } },
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite", capability: "chat", family: "google", vision: true, webSearch: true, providers: { evolink: "gemini-3.5-flash-lite" } },
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", capability: "chat", family: "google", reasoning: "optional", vision: true, videoInput: true, webSearch: true, description: "直接读视频画面和音轨", providers: { evolink: "gemini-3.8-flash" } },

  // 两个生图模型都用 quality 表达输出分辨率。
  { id: "seedream-5.0-flash", label: "Seedream 5.0 Flash", capability: "image", imageResolutions: ["1K", "1.5K", "2K"], description: "参考图免费，适合批量生图", providers: { evolink: "doubao-seedream-5.0-flash" } },
  { id: "nano-banana-3", label: "Nano Banana 3", capability: "image", imageResolutions: ["1K", "2K", "4K", "8K"], description: "高分辨率与参考图编辑", providers: { evolink: "gemini-nano-banana-3" } },

  // 参考生视频的参数由各自路由决定，画布和提交接口共用这份规格。
  { id: "seedance-2.0-mini-ref", label: "Seedance 2.0 Mini", capability: "video", videoKind: "ref", durationRange: [4, 15], videoQualities: ["480p", "720p"], defaultVideoQuality: "720p", videoAspectRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "adaptive"], videoAudio: true, maxRefImages: 9, description: "低价生成，支持图片、视频和音频参考", maxRefVideos: 3, maxRefAudio: 3, textToVideoProviderId: "seedance-2.0-mini-text-to-video", providers: { evolink: "seedance-2.0-mini-reference-to-video" } },
  { id: "wan-3.0-ref", label: "Wan 3.0", capability: "video", videoKind: "ref", durationRange: [2, 30], videoQualities: ["480p", "720p", "1080p"], defaultVideoQuality: "720p", videoAspectRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "adaptive"], videoAudio: true, maxRefImages: 10, description: "支持 1080p 和 30 秒视频", maxRefVideos: 5, maxRefAudio: 5, audioOnlyReference: true, textToVideoProviderId: "wan3.0-text-to-video", providers: { evolink: "wan3.0-reference-video" } },
  { id: "seedance-2.5-ref", label: "Seedance 2.5", capability: "video", videoKind: "ref", durationRange: [4, 30], videoQualities: ["480p", "720p", "1080p", "4k"], defaultVideoQuality: "720p", videoAspectRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "adaptive"], videoAudio: true, maxRefImages: 30, description: "支持 4K 和多参考素材", maxRefVideos: 10, maxRefAudio: 10, audioOnlyReference: true, textToVideoProviderId: "seedance-2.5-text-to-video", providers: { evolink: "seedance-2.5-reference-to-video" } },
]

// 节目、画布和 Agent 配置里保存过旧 ID，读取时映射到对应的新选项。
const REPLACED_MODELS: Readonly<Record<string, string>> = {
  "gpt-5.6": "doubao-seed-2-1-lite",
  "gpt-5.6-sol": "doubao-seed-2-1-lite",
  "deepseek-v4-flash": "deepseek-v4.1-flash",
  "claude-opus-5": "glm-5.3-flash",
  "claude-sonnet-5": "glm-5.3-flash",
  "gemini-3.5-flash": "gemini-3.5-flash-lite",
  "gemini-3.1-pro": "gemini-3.8-flash",
  "gemini-3.1-pro-preview": "gemini-3.8-flash",
  "gpt-image-2": "seedream-5.0-flash",
  "nano-banana-pro": "nano-banana-3",
  "seedance-ref": "seedance-2.0-mini-ref",
  "kling-o3-ref": "wan-3.0-ref",
  "minimax-h3-ref": "wan-3.0-ref",
}

/// 查找已启用的模型，兼容节点中存过的旧 ID。
function findModel(capability: ModelCapability, id: unknown): ModelEntry | undefined {
  if (typeof id !== "string") return undefined
  return MODEL_REGISTRY.find((entry) => entry.capability === capability && entry.id === (REPLACED_MODELS[id] ?? id))
}

/// 统一下拉框的选中值、旧配置和 API 默认模型。
export function resolveCanonicalModel(capability: ModelCapability, id?: unknown): string {
  return findModel(capability, id)?.id ?? MODEL_REGISTRY.find((entry) => entry.capability === capability)!.id
}

/// 旧节点曾经可以直接选高清，读取时保留原有的输出分辨率。
export function resolveVideoSelection(id: unknown, quality?: string): string {
  const resolution = quality?.toLowerCase()
  if ((id === "seedance-ref" || id === "kling-o3-ref") && resolution === "4k") return "seedance-2.5-ref"
  if (id === "seedance-ref" && resolution === "1080p") return "wan-3.0-ref"
  return resolveCanonicalModel("video", id)
}

/// 从默认生图升级到高清时，旧画布的 4K 预设需要落到能出 4K 的模型。
export function resolveImageSelection(id: unknown, resolution?: string): string {
  if ((!id || id === "gpt-image-2") && resolution === "4K") return "nano-banana-3"
  return resolveCanonicalModel("image", id)
}

/// 生图下拉只列当前模型能生成的分辨率。
export function imageResolutions(id: unknown): readonly string[] {
  return (findModel("image", id) ?? findModel("image", resolveCanonicalModel("image")))!.imageResolutions!
}

/// 旧画布上存了新模型不支持的档位时，使用两个生图路由共享的 2K 档。
export function resolveImageResolution(id: unknown, current?: string): string {
  const allowed = imageResolutions(id)
  return current && allowed.includes(current) ? current : "2K"
}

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
  const entry = findModel("chat", canonicalId)
  return entry?.videoInput ?? false
}

/// 某聊天模型是否支持图片输入(视觉);未知/非 chat 视为 false。
/// Agent 引用节点时据此决定:附输出图 / 抽视频关键帧(视觉模型),还是仅文本快照。
export function chatModelVision(canonicalId: unknown): boolean {
  const entry = findModel("chat", canonicalId)
  return entry?.vision ?? false
}

/// 某聊天模型支不支持原生联网搜索;未知/非 chat 一律 false。
/// 项目通过 Gemini 原生 /v1beta 接入 Google Search grounding。
export function chatModelWebSearch(canonicalId: unknown): boolean {
  const entry = findModel("chat", canonicalId)
  return entry?.webSearch ?? false
}

/// 某聊天模型的展示名(规范 ID → label);未知则回落到 id 本身。
/// 用户可见文案里别直接印规范 ID —— 那是内部标识
export function chatModelLabel(canonicalId: unknown): string {
  const entry = findModel("chat", canonicalId)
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
  const entry = findModel("chat", canonicalId)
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
  const entry = findModel("chat", resolveCanonicalModel("chat", canonicalId))
  const providerModelId = entry?.providers[provider]
  if (!providerModelId) {
    throw new Error(`模型注册表缺少 chat/${entry?.id} 在 ${provider} 的映射`)
  }
  return {
    providerModelId,
    family: entry?.family ?? "openai",
    reasoning: entry?.reasoning ?? "none",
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
  const entry = findModel("video", canonicalId)
  return entry?.durationRange ?? [4, 15]
}

/// 查找视频模型的画质、时长和参考素材约束。
const videoEntry = (canonicalId: unknown) => findModel("video", canonicalId)

/// 该视频模型能选的分辨率档。缺省是 480p/720p/1080p(Seedance / Kling 那套)
export function videoQualities(canonicalId: unknown): string[] {
  return videoEntry(canonicalId)?.videoQualities ?? ["480p", "720p", "1080p"]
}

/// 使用当前模型支持的分辨率；旧 MiniMax 的 2K 节点在 Wan 上使用 1080p。
export function resolveVideoQuality(canonicalId: unknown, current?: string): string {
  const allowed = videoQualities(canonicalId)
  if (current === "2k" && canonicalId === "wan-3.0-ref") return "1080p"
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
/// 文生模式走单独的路由，参考模式需提供该模型支持的参考素材。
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

/// 所选视频模型允许的素材数量，以及是否允许只传音频。
export function videoReferenceLimits(id: unknown) {
  const entry = videoEntry(id)
  return {
    images: videoMaxRefImages(id),
    videos: entry?.maxRefVideos ?? 3,
    audio: entry?.maxRefAudio ?? 3,
    audioOnly: entry?.audioOnlyReference ?? false,
  }
}

/// 文生和参考生选用不同上游路由，计费按同一个规范模型归类。
export function resolveVideoProviderId(id: string, mode?: "t2v" | "ref"): string {
  const entry = videoEntry(id)
  if (mode === "t2v" && entry?.textToVideoProviderId) return entry.textToVideoProviderId
  return resolveModelId("video", id)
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
    (m) => m.capability === capability && (m.providers[provider] === providerId || m.textToVideoProviderId === providerId),
  )?.id
}

/// 规范 ID → 当前供应商的真实模型 ID;未知/为空回落该能力的默认模型
export function resolveModelId(
  capability: ModelCapability,
  canonicalId: unknown,
): string {
  const provider = activeProvider()
  const entry = findModel(capability, resolveCanonicalModel(capability, canonicalId))
  const resolved = entry?.providers[provider]
  if (!resolved) {
    throw new Error(`模型注册表缺少 ${capability}/${entry?.id} 在 ${provider} 的映射`)
  }
  return resolved
}

// 工作流旁白和纯音乐使用独立的生成模型。
export const AUDIO_MODELS = { voice: "seed-audio-1.5", music: "evolink-ai-music-v6-beta" } as const
