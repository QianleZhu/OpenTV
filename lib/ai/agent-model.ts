// Agent 的流式语言模型入口(公开 API,聊天路由与工作流 Agent 节点共用)。
// 具体供应商的构造已下沉到 lib/ai/providers 的适配器;这里只按当前供应商委托,
// 保持调用方无感(换供应商不改这里、也不改调用方)。

import type { LanguageModel } from "ai"
import { resolveChatModel } from "./model-registry"
import { getActiveProvider } from "./providers/registry"

export type AgentModelFactory = (modelId?: string) => LanguageModel

/// 按「规范模型 ID」取聊天模型:解析出 { 供应商真实 ID, 模型族 } 交给当前供应商适配器,
/// 适配器按 family 分派到对应原生 SDK(OpenAI 兼容 / Claude / Gemini)。
/// options.thinking 显式开/关思考,由适配器翻译成各族的具体形态。
export function getAgentModel(
  modelId?: string,
  options?: { thinking?: "enabled" | "disabled" },
): LanguageModel {
  const spec = resolveChatModel(modelId)
  return getActiveProvider().languageModel(spec, options)
}
