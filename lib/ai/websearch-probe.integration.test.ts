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
//   · **OpenAI / Responses + web_search:透传成功,而且是最好的一条路。**
//     Evolink 有 /v1/responses(HTTP 200,回真的 response 对象),带
//     tools:[{type:"web_search"}] 时输出里同时出现 web_search_call(工具真执行了)
//     和 url_citation(真引用回来了)。
//   · **Gemini(Google Search grounding):透传成功。** 引用里回来的是
//     vertexaisearch.cloud.google.com/grounding-api-redirect/… —— 这个 URL
//     只可能来自真实 grounding,伪造不出来。
//   · **Anthropic(web_search):不透传。** Evolink 直接回 HTTP 400
//     (AI_APICallError: Bad Request),请求就没被接受。
//
// 注意:现有适配器的 OpenAI 族走的是 createDeepSeek(chat/completions 兼容口),
// 要用 Responses 得改成 createOpenAI(...).responses(id) —— SDK 有这个方法。
// DeepSeek 系没有原生搜索,想让它也能搜只能自己封 web_search 工具。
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

  // Evolink 到底有没有 /v1/responses 这个端点?这是「能不能用 Responses 格式」的前提。
  // 直接打裸 HTTP:不经过 SDK,状态码就是答案(404=没这个端点,400=有但参数不对,200=通)
  it(
    "Evolink 有没有 /v1/responses 端点",
    async () => {
      const { credentials, prisma } = await loadDeps()
      const base = (credentials.chatBaseUrl || "https://direct.evolink.ai").replace(/\/$/, "")
      try {
        const res = await fetch(`${base}/v1/responses`, {
          method: "POST",
          headers: { "content-type": "application/json", Authorization: `Bearer ${credentials.apiKey}` },
          body: JSON.stringify({ model: "gpt-5.1", input: "ping" }),
        })
        const body = await res.text()
        console.log(`\n── /v1/responses ──`)
        console.log("HTTP", res.status)
        console.log("响应:", body.slice(0, 500))
        console.log(
          "→ 判读:",
          res.ok
            ? "**端点可用,Responses 格式能走**"
            : res.status === 404
              ? "端点不存在 —— Evolink 没开 Responses"
              : `端点存在但这次被拒(${res.status}),看上面响应里的原因`,
        )
      } finally {
        await prisma.$disconnect()
      }
    },
    60_000,
  )

  // 关键一问:Responses 这条路上 web_search 能不能用?
  // /v1/responses 通不代表工具也通 —— 服务端工具要网关真的去执行搜索
  it(
    "Responses + web_search",
    async () => {
      const { credentials, prisma } = await loadDeps()
      const base = (credentials.chatBaseUrl || "https://direct.evolink.ai").replace(/\/$/, "")
      try {
        const res = await fetch(`${base}/v1/responses`, {
          method: "POST",
          headers: { "content-type": "application/json", Authorization: `Bearer ${credentials.apiKey}` },
          body: JSON.stringify({
            model: "gpt-5.1",
            input: QUERY,
            tools: [{ type: "web_search" }],
          }),
        })
        const body = await res.text()
        console.log(`\n── Responses + web_search ──`)
        console.log("HTTP", res.status)
        // 判读依据:输出里有没有 web_search 调用项 / 有没有 url_citation 注解
        const searched = body.includes("web_search_call") || body.includes("url_citation")
        console.log("出现 web_search_call / url_citation:", searched)
        console.log("响应片段:", body.slice(0, 700))
        console.log(
          "→ 判读:",
          res.ok && searched
            ? "**透传成功,真的搜了**"
            : res.ok
              ? "请求通了但没发生搜索(工具被忽略)"
              : `被拒(${res.status})`,
        )
      } finally {
        await prisma.$disconnect()
      }
    },
    120_000,
  )

  // DeepSeek 有没有原生联网?两条都试:Responses 口(带 web_search 工具)+ chat/completions 口。
  // 它是当前默认模型,能搜的话就不用为它单独封工具了
  it(
    "DeepSeek 能不能联网",
    async () => {
      const { credentials, prisma } = await loadDeps()
      const base = (credentials.chatBaseUrl || "https://direct.evolink.ai").replace(/\/$/, "")
      const headers = { "content-type": "application/json", Authorization: `Bearer ${credentials.apiKey}` }
      try {
        for (const model of ["deepseek-v4-flash", "deepseek-v4-pro"]) {
          const r1 = await fetch(`${base}/v1/responses`, {
            method: "POST",
            headers,
            body: JSON.stringify({ model, input: QUERY, tools: [{ type: "web_search" }] }),
          })
          const b1 = await r1.text()
          const searched = b1.includes("web_search_call") || b1.includes("url_citation")
          console.log(`\n── ${model} · Responses+web_search ── HTTP ${r1.status} 搜了=${searched}`)
          if (!r1.ok || !searched) console.log("  响应片段:", b1.slice(0, 300))
        }
      } finally {
        await prisma.$disconnect()
      }
    },
    180_000,
  )

  // 把**最终要上的那批模型**逐个过一遍,注册表里的 webSearch 标记按这个结果填,不靠猜。
  // Responses 口(Evolink 文档里叫 Codex integration)带 web_search;Gemini 走 grounding
  it(
    "最终模型集的联网能力矩阵",
    async () => {
      const { credentials, prisma } = await loadDeps()
      const base = (credentials.chatBaseUrl || "https://direct.evolink.ai").replace(/\/$/, "")
      const headers = { "content-type": "application/json", Authorization: `Bearer ${credentials.apiKey}` }
      const models = [
        "gpt-5.6-sol",
        "deepseek-v4-flash",
        "deepseek-v4-pro",
        "gemini-3.5-flash",
        "gemini-3.1-pro-preview",
        "claude-opus-5",
        "claude-sonnet-5",
      ]
      try {
        console.log("\n════ Responses + web_search ════")
        for (const model of models) {
          const r = await fetch(`${base}/v1/responses`, {
            method: "POST",
            headers,
            body: JSON.stringify({ model, input: QUERY, tools: [{ type: "web_search" }] }),
          })
          const b = await r.text()
          const searched = b.includes("web_search_call") || b.includes("url_citation")
          const why = r.ok ? "" : `  ← ${(b.match(/"message":"([^"]{0,120})/)?.[1] ?? b.slice(0, 90))}`
          console.log(`${searched ? "✅" : "❌"} ${model.padEnd(24)} HTTP ${r.status}${why}`)
        }
      } finally {
        await prisma.$disconnect()
      }
    },
    300_000,
  )
})