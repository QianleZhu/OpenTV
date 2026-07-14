// Agent 节点用的语言模型工厂(Vercel AI SDK):
// 走 Evolink 的 OpenAI 兼容端点(direct 直连),模型 ID 由节点配置决定。
// AI SDK 本身就是供应商抽象层——换供应商 = 换这里的 createOpenAI 配置。

import { createOpenAI } from "@ai-sdk/openai"
import type { LanguageModel } from "ai"

const DEFAULT_AGENT_MODEL = "gpt-5.1-chat"

export type AgentModelFactory = (modelId?: string) => LanguageModel

let cachedProvider: ReturnType<typeof createOpenAI> | null = null

function getProvider() {
  if (!cachedProvider) {
    const baseUrl = (
      process.env.EVOLINK_CHAT_BASE_URL || "https://direct.evolink.ai"
    ).replace(/\/$/, "")
    cachedProvider = createOpenAI({
      baseURL: `${baseUrl}/v1`,
      apiKey: process.env.EVOLINK_API_KEY ?? "",
    })
  }
  return cachedProvider
}

/// 按模型 ID 取聊天模型;留空用默认(与文案节点同一条默认链)
export function getAgentModel(modelId?: string): LanguageModel {
  const id =
    modelId?.trim() || process.env.EVOLINK_CHAT_MODEL?.trim() || DEFAULT_AGENT_MODEL
  return getProvider().chat(id)
}
