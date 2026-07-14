// 模型注册表:节点配置里存「规范模型 ID」,执行时按当前供应商解析成真实模型 ID。
// 多供应商扩展 = 给条目的 providers 多填一列 + activeProvider() 加切换逻辑;
// 节点、画布、已存的图全都不用动——这就是维护这套映射的意义。

export type ProviderName = "evolink"

export type ModelCapability = "chat" | "image" | "video"

export type ModelEntry = {
  /// 规范 ID:节点 config 里存的值,跨供应商稳定
  id: string
  /// 下拉框显示名
  label: string
  capability: ModelCapability
  /// 供应商 → 该供应商的真实模型 ID
  providers: Partial<Record<ProviderName, string>>
}

/// 每个能力的第一条 = 该能力的默认模型
export const MODEL_REGISTRY: ModelEntry[] = [
  // ── 文本(chat completions,OpenAI 兼容)──
  { id: "gpt-5.1", label: "GPT-5.1", capability: "chat", providers: { evolink: "gpt-5.1-chat" } },
  { id: "gpt-5.6", label: "GPT-5.6", capability: "chat", providers: { evolink: "gpt-5.6-sol" } },
  { id: "deepseek-v4-flash", label: "DeepSeek V4 Flash", capability: "chat", providers: { evolink: "deepseek-v4-flash" } },
  { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro(深度推理)", capability: "chat", providers: { evolink: "deepseek-v4-pro" } },
  { id: "gemini-3.5-flash", label: "Gemini 3.5 Flash", capability: "chat", providers: { evolink: "gemini-3.5-flash" } },

  // ── 生图 ──
  { id: "gpt-image-2", label: "GPT Image 2", capability: "image", providers: { evolink: "gpt-image-2" } },
  { id: "nano-banana-2", label: "Nano Banana 2(Gemini)", capability: "image", providers: { evolink: "gemini-3.1-flash-image-preview" } },
  { id: "seedream-4.5", label: "即梦 Seedream 4.5", capability: "image", providers: { evolink: "doubao-seedream-4.5" } },

  // ── 生视频(图生视频)──
  { id: "seedance-mini", label: "Seedance 2.0 Mini", capability: "video", providers: { evolink: "seedance-2.0-mini-image-to-video" } },
  { id: "seedance-fast", label: "Seedance 2.0 Fast", capability: "video", providers: { evolink: "seedance-2.0-fast-image-to-video" } },
]

/// 当前供应商。未来:按环境配置/可用性探测自动切换,调用方无感
export function activeProvider(): ProviderName {
  return "evolink"
}

/// 某能力的下拉选项(注册表的投影,供节点 configFields 使用)
export function modelOptions(capability: ModelCapability) {
  return MODEL_REGISTRY.filter((m) => m.capability === capability).map((m) => ({
    value: m.id,
    label: m.label,
  }))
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
