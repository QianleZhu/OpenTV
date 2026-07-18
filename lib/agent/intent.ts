// 意图 → Skill 选择。带「意图门」:分类器先判断用户是否已表达制作需求——
// 只是打招呼/闲聊/模糊提问 → none(返回 null,不锁定,上层保持通用对话去追问);
// 已明确 → 选最匹配领域。未配置 AI / 分类器出错 → 降级回落第一个 Skill(保证无 key 可跑)。
// 领域跟「对话」走:resolveSkill 锁定优先——已锁则直接复用,未锁且已表达需求才分类并标记落库。
// 分类器强制结构化输出(JSON schema,domainId 为 enum,只能是已知 id 或 none),不解析自由文本。

import { AGENT_SKILLS, getSkill, type AgentSkill } from "./skills"

/// 分类器的结构化产物(强制 schema 输出)
export type IntentDecision = {
  /// 命中的领域 id;"none" = 用户尚未表达明确的视频制作需求
  domainId: string
  /// 置信度 0-1(可选;留给将来低置信 clarify)
  confidence?: number
  /// 一句话理由(可选;展示 / 日志)
  rationale?: string
}

/// 意图分类器:给出最近对话 + 领域菜单,回结构化决策。真实现见 intent-classifier.ts
/// (Vercel AI SDK generateObject + zod enum 强制 domainId 只能取已知 id 或 none)。
/// conversation = 最近几轮对话窗口(见 conversationWindow),而非单条——跨轮意图靠它看清。
/// 测试注入假件(同步返回决策,无需真模型)。
export type IntentClassifier = (input: {
  conversation: string
  domains: { id: string; whenToUse: string }[]
}) => Promise<IntentDecision>

/// 返回命中的领域 Skill;若用户尚未表达明确制作需求(domainId=none 或未命中)→ null(未定)。
/// 未定 ≠ 出错:未定交给上层去追问需求,不强行套一个领域。
export async function pickSkill(
  conversation: string,
  classify?: IntentClassifier,
): Promise<AgentSkill | null> {
  if (AGENT_SKILLS.length === 0) return null
  // 无分类器(测试 / 未配置 AI)→ 降级:回落默认领域,不做意图门
  if (!classify) return AGENT_SKILLS[0]

  try {
    const { domainId } = await classify({
      conversation,
      domains: AGENT_SKILLS.map((s) => ({ id: s.id, whenToUse: s.whenToUse })),
    })
    if (domainId === "none") return null
    // enum 已把 domainId 限定为已知 id 或 none;这里再兜一层,未知一律当未定,不硬套
    return AGENT_SKILLS.find((s) => s.id === domainId) ?? null
  } catch {
    // 分类器出错(网络 / 无 key)→ 降级回落默认,保证仍可用
    return AGENT_SKILLS[0]
  }
}

/// 对话级领域锁定:
///   - 已锁且技能包仍存在 → 直接复用,不分类(changed=false)
///   - 未锁 / 锁定 id 已失效 → 分类一次;命中且与当前锁不同 → changed=true(供调用方落库锁定)
/// 纯函数(getSkill/pickSkill 均可注入或纯):锁定与落库解耦,便于单测。
export async function resolveSkill(opts: {
  lockedSkillId?: string | null
  conversation: string
  classify?: IntentClassifier
}): Promise<{ skill: AgentSkill | null; changed: boolean }> {
  const locked = opts.lockedSkillId ? getSkill(opts.lockedSkillId) : undefined
  if (locked) return { skill: locked, changed: false }
  const skill = await pickSkill(opts.conversation, opts.classify)
  return { skill, changed: Boolean(skill) && skill?.id !== opts.lockedSkillId }
}

/// 给意图分类器的「最近对话窗口」:取最后 maxTurns 条,压成 "用户/AI: 文本" 多行并限长。
/// 跨轮意图靠它——单看最后一条可能判 none(如"关于耳机"),结合最近几轮才看清是宣传片需求。
/// 纯函数(不依赖 UIMessage 形状,便于测试);调用方把消息映射成 {role,text} 传入。
export function conversationWindow(
  turns: { role: string; text: string }[],
  opts: { maxTurns?: number; maxChars?: number } = {},
): string {
  const { maxTurns = 6, maxChars = 1200 } = opts
  const lines = turns
    .slice(-maxTurns)
    .map((t) => ({ role: t.role, text: t.text.trim() }))
    .filter((t) => t.text.length > 0)
    .map((t) => `${t.role === "user" ? "用户" : "AI"}: ${t.text}`)
  return lines.join("\n").slice(-maxChars)
}
