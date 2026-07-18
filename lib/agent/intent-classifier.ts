// 意图分类器(服务端实现):便宜快模型 + generateObject 强制结构化输出。
// domainId 用 zod enum(已知领域 id + "none")锁死输出空间——模型吐不出别的,
// 不再解析自由文本。ai SDK / 供应商适配器惰性引入,别进客户端包(与工具层同规矩)。

import { z } from "zod"
import type { IntentClassifier } from "./intent"

/// 分类用的规范模型 ID:选便宜快、无可见思考的(注册表 reasoning=none),降延迟与成本
const INTENT_MODEL = "gemini-3.5-flash"

export const intentClassify: IntentClassifier = async ({ conversation, domains }) => {
  const { generateObject } = await import("ai")
  const { getAgentModel } = await import("@/lib/ai/agent-model")

  // domainId 限定为「none + 已知领域 id」——enum 转成 JSON schema 后约束模型输出空间。
  // none 放首位:让元组类型天然为 [string, ...string[]],满足 z.enum(顺序不影响校验)
  const schema = z.object({
    domainId: z
      .enum(["none", ...domains.map((d) => d.id)])
      .describe("最匹配的领域 id;用户尚未表达明确的视频制作需求时为 none"),
    confidence: z.number().min(0).max(1).optional().describe("判断置信度 0-1"),
    rationale: z.string().max(120).optional().describe("一句话理由"),
  })

  const menu = domains.map((d) => `${d.id}: ${d.whenToUse}`).join("\n")
  const { object } = await generateObject({
    model: getAgentModel(INTENT_MODEL),
    schema,
    // 分类要确定性;单次失败即回落(pickSkill 兜底到第一个 Skill / 上层保持通用对话)
    temperature: 0,
    maxRetries: 1,
    prompt:
      `你是短视频创作平台的意图分类器。结合下面最近的对话,判断用户是否已经明确表达了「要制作某类视频」的需求。\n` +
      `- 尚未表达(打招呼、闲聊、模糊提问、还在了解阶段)→ domainId = none。\n` +
      `- 已表达 → domainId 选最匹配的领域。以最新的用户意图为准,别被更早的话题带偏。\n` +
      `可选领域:\n${menu}\n\n最近对话:\n${conversation}`,
  })
  return object
}
