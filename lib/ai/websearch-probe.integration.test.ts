// 探测:Evolink 这层网关能不能透传各家的**原生联网搜索**(服务端工具)。
//
// 为什么必须实测:我们用官方 provider SDK 指向 Evolink 的 baseURL,所以代码上能表达
// anthropic 的 web_search / Gemini 的 Google Search grounding。但网关通常只老实转发
// chat/completions 的标准字段,provider 特有的服务端工具参数经常被吞掉或直接 400 ——
// 这是网关行为,从代码里判断不出来。
//
// 会花钱(几次真实调用 + 搜索本身可能计费),所以默认跳过:
//   RUN_WEBSEARCH_PROBE=1 npm test -- websearch-probe
//
// ── 2026-08-07 实测结论 ──────────────────────────────────────────────
//   · **Gemini(Google Search grounding):透传成功。** 引用里回来的是
//     vertexaisearch.cloud.google.com/grounding-api-redirect/… —— 这个 URL
//     只可能来自真实 grounding,伪造不出来。
//   · **Anthropic(web_search):不透传。** Evolink 直接回 HTTP 400
//     (AI_APICallError: Bad Request),请求就没被接受。
//   · OpenAI 系没测:它的 web_search 走 Responses API,而这里的适配器建在
//     chat/completions 上,是另一条路,要测得先改适配器。
//
// 所以要做联网,当下唯一可用的原生路子是 **Gemini**;想让 DeepSeek 之类也能搜,
// 得自己封一个 web_search 工具(接搜索 API)。
// ─────────────────────────────────────────────────────────────────────
//
// 判读方式:**看有没有真的发生工具调用 + 有没有引用回来**,不看回答内容。
// 第一版探针问「今天几号」—— 那是个坏问题:两个模型都能从上下文里的系统时间直接答出来,
// 根本用不着搜。改成问一个只有抓取网页才可能知道的事实,并且直接打印 toolCalls。

import { describe, it } from "vitest"
import { anthropic } from "@ai-sdk/anthropic"
import { google } from "@ai-sdk/google"

const RUN = process.env.RUN_WEBSEARCH_PROBE === "1"
const d = RUN ? describe : describe.skip

// 只有真去抓网页才可能知道:一个小站的具体内容,训练数据里几乎不可能有,
// 也没法从上下文猜。**明确要求它先搜索**,把「模型懒得用工具」这个变量排除掉
const QUERY =
  "请先用联网搜索工具查一下网站 opentv.fans 是做什么的,然后用一句话总结,并附上你检索到的链接。如果你没有联网能力,直接说「我无法联网」。"

async function loadDeps() {
  const [{ resolveAiCredentials }, { runWithAiCredentials }, ai, { prisma }] = await Promise.all([
    import("@/lib/credentials/store"),
    import("@/lib/ai/credentials"),
    import("ai"),
    import("@/lib/db"),
  ])
  const row = await prisma.providerCredential.findFirst({ select: { userId: true } })
  if (!row) throw new Error("库里没有任何 provider_credential,先在「设置 → AI 服务」填一个")
  const credentials = await resolveAiCredentials(row.userId)
  if (!credentials) throw new Error("取不到可用凭证")
  return { credentials, runWithAiCredentials, ai, prisma }
}

/// 打印判读依据。结论看两样:**工具调用有没有真发生**、引用有没有回来
function report(label: string, text: string, sources: unknown[], toolCalls: unknown[]) {
  console.log(`\n── ${label} ──`)
  console.log("工具调用数:", toolCalls.length, toolCalls.length ? JSON.stringify(toolCalls).slice(0, 200) : "")
  console.log("引用数:", sources.length)
  if (sources.length > 0) console.log("引用样本:", JSON.stringify(sources[0]).slice(0, 200))
  console.log("回复:", text.slice(0, 300))
  console.log(
    "→ 判读:",
    toolCalls.length > 0 || sources.length > 0 ? "**透传成功,真的搜了**" : "没有发生搜索(网关未透传,或模型拒绝调用)",
  )
}

d("原生联网搜索透传探测(需 RUN_WEBSEARCH_PROBE=1,会花钱)", () => {
  it(
    "Anthropic web_search",
    async () => {
      const { credentials, runWithAiCredentials, ai, prisma } = await loadDeps()
      const { streamText } = ai
      try {
        const result = await runWithAiCredentials(credentials, async () => {
          const { createAnthropic } = await import("@ai-sdk/anthropic")
          const base = (credentials.chatBaseUrl || "https://direct.evolink.ai").replace(/\/$/, "")
          const model = createAnthropic({
            baseURL: `${base}/v1`,
            apiKey: "unused",
            fetch: (url, init) => {
              const headers = new Headers(init?.headers)
              headers.delete("x-api-key")
              headers.set("Authorization", `Bearer ${credentials.apiKey}`)
              return fetch(url, { ...init, headers })
            },
          })("claude-sonnet-5")
          const r = streamText({
            model,
            prompt: QUERY,
            tools: { web_search: anthropic.tools.webSearch_20250305({ maxUses: 2 }) },
            // AI SDK 把流内错误包成「No output generated」,原因看不见。
            // 这里原样打出来 —— 400/不支持/解析失败 是完全不同的结论
            onError: ({ error }) => {
              console.log("流内错误原文:", JSON.stringify(error, Object.getOwnPropertyNames(error)).slice(0, 700))
            },
          })
          return { text: await r.text, sources: await r.sources, toolCalls: await r.toolCalls }
        })
        report("Anthropic web_search", result.text, result.sources, result.toolCalls)
      } catch (e) {
        // 不 throw:探针是来**记录网关现状**的,「不支持」是一个结论而不是测试失败
        console.log("\n── Anthropic web_search ── 请求被拒 = 网关不透传:", (e as Error).message.slice(0, 200))
      } finally {
        await prisma.$disconnect()
      }
    },
    120_000,
  )

  it(
    "Gemini Google Search grounding",
    async () => {
      const { credentials, runWithAiCredentials, ai, prisma } = await loadDeps()
      const { streamText } = ai
      try {
        const result = await runWithAiCredentials(credentials, async () => {
          const { createGoogleGenerativeAI } = await import("@ai-sdk/google")
          const base = (credentials.chatBaseUrl || "https://direct.evolink.ai").replace(/\/$/, "")
          const model = createGoogleGenerativeAI({
            baseURL: `${base}/v1beta`,
            apiKey: "unused",
            fetch: (url, init) => {
              const u = new URL(typeof url === "string" ? url : url.toString())
              u.searchParams.delete("key")
              const headers = new Headers(init?.headers)
              headers.delete("x-goog-api-key")
              headers.set("Authorization", `Bearer ${credentials.apiKey}`)
              return fetch(u, { ...init, headers })
            },
          })("gemini-3.1-pro-preview")
          const r = streamText({
            model,
            prompt: QUERY,
            tools: { google_search: google.tools.googleSearch({}) },
          })
          return { text: await r.text, sources: await r.sources, toolCalls: await r.toolCalls }
        })
        report("Gemini grounding", result.text, result.sources, result.toolCalls)
      } catch (e) {
        console.log("\n── Gemini grounding ── 请求被拒 = 网关不透传:", (e as Error).message.slice(0, 200))
      } finally {
        await prisma.$disconnect()
      }
    },
    120_000,
  )
})
