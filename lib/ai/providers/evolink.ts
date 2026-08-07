// Evolink 供应商适配器:第一个 ProviderAdapter 实现。
//   gateway()       复用已有 evolink 客户端(satisfies AiGateway)
//   languageModel() 按模型族分派到对应原生 SDK,统一指向 Evolink 的原生端点(Bearer 鉴权):
//     openai    → @ai-sdk/deepseek(OpenAI 兼容超集,认 reasoning_content)  /v1/chat/completions
//     anthropic → @ai-sdk/anthropic(Claude extended thinking)               /v1/messages
//     google    → @ai-sdk/google(Gemini thinkingConfig)                     /v1beta …:generateContent
// 各族的思考差异都用「自定义 fetch 注入请求体」实现,保持 languageModel 返回统一的 LanguageModel:
//   deepseek → thinking:{type};anthropic → thinking:{type,budget_tokens};google → thinkingConfig。
// 供应商私有差异(端点、鉴权头、默认模型、思考字段形状)全部收敛在这里。

import { createDeepSeek } from "@ai-sdk/deepseek"
import { createAnthropic } from "@ai-sdk/anthropic"
import { createGoogleGenerativeAI } from "@ai-sdk/google"
import { createOpenAI, openai } from "@ai-sdk/openai"
import { google } from "@ai-sdk/google"
import type { LanguageModel, ToolSet } from "ai"
import { requireAiCredentials } from "../credentials"
import { getEvolinkClient, isEvolinkConfigured } from "../evolink"
import type { ChatModelSpec, ProviderAdapter } from "./types"

// gpt-5.1 已下掉,兜底跟着换成 5.6(注册表里的 evolink id)
const DEFAULT_CHAT_MODEL = "gpt-5.6-sol"
const THINKING_BUDGET = 2048

/// 凭证来自请求上下文(组织的配置表),不读 .env——见 lib/ai/credentials.ts。
/// 【构造时就取走】:流式回复的 HTTP 请求可能在路由 handler 返回之后才真正发出,
/// 那时请求上下文已经不在了。所以模型对象在创建时把 key/基址闭包持有,别在 fetch 里现取。
function chatConfig() {
  const credentials = requireAiCredentials()
  return {
    apiKey: credentials.apiKey,
    baseUrl: (credentials.chatBaseUrl || "https://direct.evolink.ai").replace(/\/$/, ""),
  }
}

/// 自定义 fetch:强制 Bearer 鉴权(删掉各 SDK 默认的 x-api-key/x-goog-api-key/?key),
/// 并可选地把 thinking 相关字段深合并进请求体(各族形状不同)。
function evolinkFetch(
  apiKey: string,
  mergeBody?: (body: Record<string, unknown>) => Record<string, unknown>,
): typeof fetch {
  return (async (url, init) => {
    const u = new URL(typeof url === "string" ? url : (url as URL).toString())
    u.searchParams.delete("key")
    const headers = new Headers(init?.headers)
    headers.delete("x-api-key")
    headers.delete("x-goog-api-key")
    headers.set("Authorization", `Bearer ${apiKey}`)
    let body = init?.body
    if (mergeBody && typeof body === "string") {
      try {
        body = JSON.stringify(mergeBody(JSON.parse(body)))
      } catch {
        /* 非 JSON 体不动 */
      }
    }
    return fetch(u, { ...init, headers, body })
  }) as typeof fetch
}

/* ---------------- 各族的 LanguageModel 构造 ---------------- */

/// 要联网时 OpenAI 族换走 **Responses 口**(/v1/responses,Evolink 文档里叫 Codex integration)。
/// 实测只有这条路能带 tools:[{type:"web_search"}] 并真的执行搜索;chat/completions 口不行。
/// 注意 thinking 那套注入不搬过来:Responses 的请求体是另一套(它有自己的 reasoning 字段),
/// 硬塞 chat/completions 的 thinking 字段只会被拒。
function openaiResponsesModel(id: string): LanguageModel {
  const { apiKey, baseUrl } = chatConfig()
  return createOpenAI({
    baseURL: `${baseUrl}/v1`,
    apiKey,
    fetch: evolinkFetch(apiKey),
  }).responses(id || DEFAULT_CHAT_MODEL)
}

function openaiModel(id: string, thinking?: "enabled" | "disabled"): LanguageModel {
  // DeepSeek 系:thinking 扩展字段注入顶层;GPT 无此字段但注入无害(默认模型兜底 GPT)
  const merge = thinking ? (b: Record<string, unknown>) => ({ ...b, thinking: { type: thinking } }) : undefined
  const { apiKey, baseUrl } = chatConfig()
  return createDeepSeek({ baseURL: `${baseUrl}/v1`, apiKey, fetch: evolinkFetch(apiKey, merge) })(
    id || DEFAULT_CHAT_MODEL,
  )
}

function anthropicModel(id: string, thinking?: "enabled" | "disabled"): LanguageModel {
  // Claude extended thinking:thinking:{type,budget_tokens} 注入 messages 请求体
  const merge =
    thinking === "enabled"
      ? (b: Record<string, unknown>) => ({ ...b, thinking: { type: "enabled", budget_tokens: THINKING_BUDGET } })
      : undefined
  const { apiKey, baseUrl } = chatConfig()
  return createAnthropic({ baseURL: `${baseUrl}/v1`, apiKey: "unused", fetch: evolinkFetch(apiKey, merge) })(id)
}

function googleModel(id: string, thinking?: "enabled" | "disabled"): LanguageModel {
  // Gemini:includeThoughts 让思考文本可见;disabled 用 thinkingBudget:0 关闭
  const merge =
    thinking === "enabled"
      ? (b: Record<string, unknown>) => mergeGenConfig(b, { includeThoughts: true })
      : thinking === "disabled"
        ? (b: Record<string, unknown>) => mergeGenConfig(b, { thinkingBudget: 0 })
        : undefined
  const { apiKey, baseUrl } = chatConfig()
  return createGoogleGenerativeAI({
    baseURL: `${baseUrl}/v1beta`,
    apiKey: "unused",
    fetch: evolinkFetch(apiKey, merge),
  })(id)
}

/// 深合并 generationConfig.thinkingConfig(Gemini 原生请求体结构)
function mergeGenConfig(body: Record<string, unknown>, thinkingConfig: Record<string, unknown>) {
  const gen = (body.generationConfig ?? {}) as Record<string, unknown>
  const existing = (gen.thinkingConfig ?? {}) as Record<string, unknown>
  return { ...body, generationConfig: { ...gen, thinkingConfig: { ...existing, ...thinkingConfig } } }
}

export const evolinkAdapter: ProviderAdapter = {
  name: "evolink",

  isConfigured: isEvolinkConfigured,

  gateway() {
    return getEvolinkClient()
  },

  /// 各族的原生联网搜索工具。**由供应商服务端执行**,不是我们实现的 tool ——
  /// 所以它不进 buildAgentTools,而是在这里给出、由聊天路由 merge 进 streamText 的 tools。
  /// 不支持的族返回空:调用方不用判族,直接展开就行。
  webSearchTools(spec: ChatModelSpec): ToolSet {
    // 这里的 as ToolSet 是必要的:provider-executed 工具(服务端执行、没有本地 execute)
    // 不结构匹配泛型 ToolSet —— AI SDK 期望它们在 streamText 调用点被推断,而我们要把
    // 「哪个族用哪个搜索工具」收敛在适配器里(供应商差异不该漏到路由层)。
    if (spec.family === "google") {
      // Gemini 走 Google Search grounding(原生 /v1beta 那条路)
      return { google_search: google.tools.googleSearch({}) } as unknown as ToolSet
    }
    if (spec.family === "anthropic") {
      // Anthropic 的 web_search 被 Evolink 直接 400(实测),不给
      return {}
    }
    return { web_search: openai.tools.webSearch({}) } as unknown as ToolSet
  },

  languageModel(spec: ChatModelSpec, options): LanguageModel {
    const thinking = options?.thinking
    // 联网 + OpenAI 族 → 换 Responses 口。其余族的搜索是「加个工具」,模型构造不变
    if (options?.webSearch && spec.family !== "anthropic" && spec.family !== "google") {
      return openaiResponsesModel(spec.providerModelId)
    }
    switch (spec.family) {
      case "anthropic":
        return anthropicModel(spec.providerModelId, thinking)
      case "google":
        return googleModel(spec.providerModelId, thinking)
      case "openai":
      default:
        return openaiModel(spec.providerModelId, thinking)
    }
  },
}
