// 音色注册表:内容文档(角色.音色)与 tts 节点存「规范音色 ID」,执行时按供应商解析成真实音色。
// 与 model-registry 同构——多供应商扩展 = providers 多填一列;内容、节点、已存的图全不用动。
// 这是「声音一致性」的锚:一个角色绑定一个规范音色 ID,每次配音都解析到同一副嗓子。
//
// ⚠️ evolink 列的真实音色 ID 需对照 Evolink(doubao-seed-audio)文档校准;
// 结构已就位,校准只改这一处。

import { activeProvider, type ProviderName } from "./model-registry"

export { activeProvider }

export type VoiceEntry = {
  /// 规范 ID:内容文档与节点 config 里存的值,跨供应商稳定
  id: string
  /// 下拉框显示名(戏剧口吻,创作者可懂)
  label: string
  /// 供应商 → 该供应商的真实音色 ID
  providers: Partial<Record<ProviderName, string>>
}

/// 第一条 = 默认音色
export const VOICE_REGISTRY: VoiceEntry[] = [
  { id: "pangbai-male-1", label: "旁白 · 沉稳男声", providers: { evolink: "zh_male_narrator" } },
  { id: "qingnian-male-1", label: "青年 · 少年男声", providers: { evolink: "zh_male_qingnian" } },
  { id: "laozhe-male-1", label: "老者 · 苍老男声", providers: { evolink: "zh_male_laozhe" } },
  { id: "shaonv-female-1", label: "少女 · 清亮女声", providers: { evolink: "zh_female_shaonv" } },
  { id: "yujie-female-1", label: "御姐 · 成熟女声", providers: { evolink: "zh_female_yujie" } },
]

/// 音色下拉选项(注册表的投影,tts 节点 configFields 使用)
export function voiceOptions() {
  return VOICE_REGISTRY.map((v) => ({ value: v.id, label: v.label }))
}

/// 规范 ID → 当前供应商的真实音色 ID;未知/为空回落默认音色(第一条)
export function resolveVoiceId(canonicalId: unknown): string {
  const provider = activeProvider()
  const match =
    typeof canonicalId === "string" && canonicalId
      ? VOICE_REGISTRY.find((v) => v.id === canonicalId)
      : undefined
  const entry = match ?? VOICE_REGISTRY[0]
  const resolved = entry?.providers[provider]
  if (!resolved) {
    throw new Error(`音色注册表缺少 ${entry?.id} 在 ${provider} 的映射`)
  }
  return resolved
}
