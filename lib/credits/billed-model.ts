// 文本计费：在供应商适配器统一注册中间件，按模型返回的实际 token 用量结算站内积分。

import "server-only"

import { wrapLanguageModel, type LanguageModel, type LanguageModelMiddleware } from "ai"
import { canonicalFromProviderId } from "@/lib/ai/model-registry"
import { currentBilling } from "./context"
import { settleTextUsage } from "./store"

/// 从 AI SDK 的 usage 里取 token 数。
///
/// ⚠️ **inputTokens / outputTokens 是嵌套对象,不是数字**:
///   inputTokens:  { total, noCache, cacheRead, cacheWrite }
///   outputTokens: { total, text, reasoning }
/// 我第一版按数字读,于是恒为 0、然后被「取不到就不收」静默吞掉 —— 聊天一直免费,
/// 而日志里一个字都没有。所以现在:① 认对象也认数字(旧版本/别的供应商可能是扁的);
/// ② 读不出来就**大声报错**,不再默默放过(悄悄免费比报错难查一百倍)。
/// 导出只为了能单测 —— 它读的是 SDK 的私有形状,而形状变了就是「聊天悄悄免费」,
/// 必须有一条钉着真实形状的测试
export function readUsage(usage: unknown): {
  tokensIn: number
  tokensOut: number
  cacheReadTokens: number
  cacheWriteTokens: number
} | null {
  const u = (usage ?? {}) as Record<string, unknown>

  const nonNeg = (v: unknown): number | null =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null

  /// 取「总数」:嵌套对象取 .total,扁平形状就是它自己
  const total = (v: unknown): number | null =>
    nonNeg(v) ?? (v && typeof v === "object" ? nonNeg((v as Record<string, unknown>).total) : null)

  /// 取某个细分(cacheRead / cacheWrite):**只看对象内部**。
  /// 别在这里回落到裸数字 —— 扁平形状下 inputTokens 是「总数」,
  /// 把它当成「全部命中缓存」会给出一个天大的折扣(测试抓到过)
  const part = (v: unknown, key: string): number | null =>
    v && typeof v === "object" ? nonNeg((v as Record<string, unknown>)[key]) : null

  const tokensIn = total(u.inputTokens) ?? total(u.promptTokens)
  const tokensOut = total(u.outputTokens) ?? total(u.completionTokens)
  if (tokensIn === null && tokensOut === null) return null

  return {
    tokensIn: tokensIn ?? 0,
    tokensOut: tokensOut ?? 0,
    // 细分拿不到就当 0 —— quoteText 会把剩下的全按「未命中」全价算(保守方向)
    cacheReadTokens: part(u.inputTokens, "cacheRead") ?? nonNeg(u.cachedInputTokens) ?? 0,
    cacheWriteTokens: part(u.inputTokens, "cacheWrite") ?? 0,
  }
}

/// 给一个语言模型套上计费。providerModelId 用来反查规范 ID(价目表按规范 ID 索引)
export function withTextBilling(model: LanguageModel, providerModelId: string): LanguageModel {
  const middleware: LanguageModelMiddleware = {
    async wrapGenerate({ doGenerate }) {
      const result = await doGenerate()
      void charge(providerModelId, result.usage)
      return result
    },

    async wrapStream({ doStream }) {
      const { stream, ...rest } = await doStream()
      // 流式:usage 在 finish 分片里。**别 await 结算**,否则会拖住最后一个分片
      // (用户看着光标停住,只为了写一条流水)—— 计费失败也不该影响已经生成好的回复
      const billed = stream.pipeThrough(
        new TransformStream({
          transform(chunk, controller) {
            if (chunk.type === "finish") void charge(providerModelId, chunk.usage)
            controller.enqueue(chunk)
          },
        }),
      )
      return { stream: billed, ...rest }
    },
  }

  // AI SDK 的 LanguageModel 联合类型里含「模型 ID 字符串」这种简写,而 wrapLanguageModel
  // 只能包实例。我们的适配器一律返回实例,所以这里只是把类型收窄;真拿到字符串就原样放过
  // (那种情况下没有可挂的钩子,包不了)
  if (typeof model === "string") {
    console.error(`[credits] 语言模型是字符串形式(${model}),没法挂计费中间件`)
    return model
  }
  return wrapLanguageModel({ model, middleware })
}

/// 真正落账。失败只记日志:回复已经给出去了,这时候抛错除了刷屏没有任何用
async function charge(providerModelId: string, usage: unknown): Promise<void> {
  const billing = currentBilling()
  if (!billing) return

  const modelId = canonicalFromProviderId("chat", providerModelId)
  if (!modelId) {
    // 没登记价格的模型不该悄悄免费,但文本是**后置**结算 —— 这时候拦已经太晚了。
    // 所以只能记一条明显的日志,让它在下一次核对价目表时被发现
    console.error(`[credits] 文本模型未登记价格,本轮没收费:${providerModelId}`)
    return
  }

  const parsed = readUsage(usage)
  if (!parsed) {
    // **别静默**:这只可能是 SDK 的 usage 形状变了,而后果是聊天悄悄免费。
    // 第一版就是这么错过一次的(按数字读嵌套对象 → 恒为 0 → 什么都没发生)
    console.error(
      `[credits] 读不出 usage,本轮没收费(模型 ${providerModelId})。usage=`,
      JSON.stringify(usage)?.slice(0, 300),
    )
    return
  }
  if (parsed.tokensIn === 0 && parsed.tokensOut === 0) return // 真的没用量(空回复)

  try {
    await settleTextUsage({ userId: billing.userId, projectId: billing.projectId, modelId, ...parsed })
  } catch (e) {
    console.error("[credits] 文本结算失败", e)
  }
}
