// Evolink 供应商适配器:第一个 ProviderAdapter 实现。
//   gateway()       复用已有 evolink 客户端(satisfies AiGateway)
//   languageModel() 按模型族分派到对应原生 SDK,统一指向 Evolink 的原生端点(Bearer 鉴权):
//     openai    → @ai-sdk/deepseek(OpenAI 兼容超集,认 reasoning_content)  /v1/chat/completions
//     google    → @ai-sdk/google(Gemini thinkingConfig)                     /v1beta …:generateContent
// 各族的思考差异都用「自定义 fetch 注入请求体」实现,保持 languageModel 返回统一的 LanguageModel:
//   DeepSeek、豆包走 thinking.type，Gemini 走 thinkingConfig.thinkingLevel。
// 供应商私有差异(端点、鉴权头、默认模型、思考字段形状)全部收敛在这里。

import { createDeepSeek } from "@ai-sdk/deepseek"
import { createGoogleGenerativeAI } from "@ai-sdk/google"
import { createOpenAI } from "@ai-sdk/openai"
import { google } from "@ai-sdk/google"
import { wrapLanguageModel, type LanguageModel, type LanguageModelMiddleware, type ToolSet } from "ai"
import { requireAiCredentials } from "../credentials"
import { getEvolinkClient, isEvolinkConfigured } from "../evolink"
import type { ChatModelSpec, ProviderAdapter } from "./types"

/// 凭证来自请求上下文(组织的配置表),不读 .env——见 lib/ai/credentials.ts。
/// 【构造时就取走】:流式回复的 HTTP 请求可能在路由 handler 返回之后才真正发出,
/// 那时请求上下文已经不在了。所以模型对象在创建时把 key/基址闭包持有,别在 fetch 里现取。
function chatConfig(defaultBaseUrl = "https://api.evolink.ai") {
  const credentials = requireAiCredentials()
  return {
    apiKey: credentials.apiKey,
    baseUrl: (credentials.chatBaseUrl || defaultBaseUrl).replace(/\/$/, ""),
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

// ⚠️ **Responses 口(/v1/responses)不能用来跑多轮对话**,实测三次撞墙后放弃:
//   ① 「Duplicate item found with id rs_…」—— 多步工具循环把同一个推理项存进多条消息
//   ② 剥掉推理后换成「…with id msg_…」—— 正文项也一样
//   ③ 剥掉全部 providerMetadata 后换成「The requested item was created under a
//      **different Azure OpenAI resource**」
// ③ 是决定性的:Evolink 是网关,会把请求路由到多个上游 Azure 实例,而服务端 item id
// **只在创建它的那个实例上有效**。也就是说哪怕我们把 id 剥得再干净,只要历史里还带着
// 任何服务端 item 引用、且这次请求落到另一个实例,就必然 400 —— 这不是清理能解决的,
// 是这层网关下 Responses 有状态语义本身不成立。
// 所以 OpenAI 族的联网搜索(只有 Responses 口支持)在 Evolink 上用不了,
// 注册表里那两个 webSearch 已改回 false。Gemini 的 grounding 不受影响:
// 它是**无状态**的 —— 搜索是普通 generateContent 上的一个工具,不回传 item id。

/// 根据消息是否含附件选择 DeepSeek 的请求格式。
function hasMedia(prompt: Parameters<NonNullable<LanguageModelMiddleware["wrapGenerate"]>>[0]["params"]["prompt"]): boolean {
  return prompt.some((message) => message.role === "user" && message.content.some((part) => part.type === "file"))
}

/// GLM 走 JSON 对象模式。把 schema 写入系统提示词，返回后仍由 AI SDK 按 schema 校验。
function glmJsonMode(body: Record<string, unknown>): Record<string, unknown> {
  const format = body.response_format as { type?: string; json_schema?: { schema?: unknown } } | undefined
  if (format?.type !== "json_schema" || !format.json_schema?.schema || !Array.isArray(body.messages)) {
    return body
  }
  return {
    ...body,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: `请返回符合以下 JSON Schema 的对象：${JSON.stringify(format.json_schema.schema)}` },
      ...body.messages,
    ],
  }
}

/// 构造 OpenAI 兼容模型。DeepSeek 文本请求保留 SDK 的推理历史，含图请求走能发送 image_url 的客户端。
function openaiModel(modelId: string, thinking?: "enabled" | "disabled"): LanguageModel {
  const { apiKey, baseUrl } = chatConfig()
  const baseURL = `${baseUrl}/v1`
  const withThinking = (type: "enabled" | "disabled") => (body: Record<string, unknown>) => ({
    ...body,
    thinking: { type },
  })
  const isDeepSeek = modelId.startsWith("deepseek")
  // 含图走兼容口的非思考模式，避免工具循环要求原样回传兼容 SDK 不保留的 reasoning_content。
  const merge = isDeepSeek || modelId === "doubao-seed-2-1-lite"
    ? withThinking("disabled")
    : modelId === "glm-5.3-flash" ? glmJsonMode : undefined
  const compatible = createOpenAI({ baseURL, apiKey, fetch: evolinkFetch(apiKey, merge) }).chat(modelId)
  if (!isDeepSeek) return compatible

  const textModel = createDeepSeek({
    baseURL,
    apiKey,
    fetch: evolinkFetch(apiKey, thinking ? withThinking(thinking) : undefined),
  })(modelId)
  return wrapLanguageModel({
    model: textModel,
    middleware: {
      async wrapGenerate({ params, doGenerate }) {
        return hasMedia(params.prompt) ? compatible.doGenerate(params) : doGenerate()
      },
      async wrapStream({ params, doStream }) {
        return hasMedia(params.prompt) ? compatible.doStream(params) : doStream()
      },
    },
  })
}

/// Gemini 3.x 接收级别枚举；3.8 Flash 的最低级别为 low。
function googleModel(id: string, thinking?: "enabled" | "disabled"): LanguageModel {
  const level = thinking === "enabled" ? "high" : thinking === "disabled" ? "low" : undefined
  const merge = level
    ? (body: Record<string, unknown>) => mergeGenConfig(body, { thinkingLevel: level, includeThoughts: thinking === "enabled" })
    : id === "gemini-3.5-flash-lite"
      ? (body: Record<string, unknown>) => mergeGenConfig(body, { thinkingLevel: "medium" })
      : undefined
  // Flash Lite 使用模型页的原生 API 网关；3.8 Flash 的原生示例使用直连基址。
  const { apiKey, baseUrl } = chatConfig(id === "gemini-3.8-flash" ? "https://direct.evolink.ai" : undefined)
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
    // 项目的原生联网工具由 Gemini 提供。
    return {}
  },

  languageModel(spec: ChatModelSpec, options): LanguageModel {
    // 注意:**不再因为要联网而切 Responses 口** —— 见上面那段说明(网关路由 + 有状态
    // item id 不兼容)。OpenAI 族现在一律走 chat/completions,联网只剩 Gemini 那条路。
    const thinking = options?.thinking
    switch (spec.family) {
      case "google":
        return googleModel(spec.providerModelId, thinking)
      case "openai":
      default:
        return openaiModel(spec.providerModelId, thinking)
    }
  },
}
