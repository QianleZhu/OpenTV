// 文本计费:把 LanguageModel 包一层中间件,按**实际 token 用量**结算积分。
//
// ## 为什么文本必须「后置结算」,而图片/视频是「先扣后调」
// 视频的时长、图片的张数在调用前就是确定的,所以能先算出确切金额再扣。
// 文本不行 —— 花多少钱取决于模型吐了多少 token,只有调用结束才知道。
// 于是这里是两段:
//   ① 调用前只做一次**余额闸门**(balance > 0 才让开始),不冻结金额;
//   ② 调用结束拿到 usage,按真实 token 数结算。
//
// ## 这个闸门为什么不是「冻结预估额」
// 预估文本花费要猜输出长度,猜低了等于没挡住、猜高了会把余额充足的用户拒掉。
// 而单轮对话的绝对金额远小于一条视频(最贵的 gpt-5.6 一轮重度会话 $3.60,
// 而余额不足时最多也就透支这一轮),所以「有余额就放行、结束按实收」是划算的取舍。
// **代价写在这儿:余额恰好见底时,最后一轮对话可能欠一点账。** 结算用的是
// 「扣到 0 为止」而不是抛错 —— 已经把话说完了再报余额不足,对用户毫无意义。
//
// ## 挂在哪
// `lib/ai/providers/registry.ts` 里 languageModel() 的返回值统一过这一层,
// 和 gateway() 套 withBilling 同一个位置、同一个理由:调用点只有一个入口
// (lib/ai/agent-model.ts),但将来会有更多,散着写迟早漏。

import "server-only"

import { wrapLanguageModel, type LanguageModel, type LanguageModelMiddleware } from "ai"
import { canonicalFromProviderId } from "@/lib/ai/model-registry"
import { currentBilling } from "./context"
import { settleTextUsage } from "./store"

/// 从 AI SDK 的 usage 里取输入/输出 token。字段名在各版本/各族之间有出入,
/// 所以宽松地认几种形状 —— 取不到就当 0(宁可不收,也不要凭空编一个用量)
function readUsage(usage: unknown): { tokensIn: number; tokensOut: number } {
  const u = (usage ?? {}) as Record<string, unknown>
  const num = (...keys: string[]) => {
    for (const k of keys) {
      const v = u[k]
      if (typeof v === "number" && Number.isFinite(v) && v >= 0) return v
    }
    return 0
  }
  return {
    tokensIn: num("inputTokens", "promptTokens"),
    tokensOut: num("outputTokens", "completionTokens"),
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
  if (!billing || billing.mode === "own-key") return

  const modelId = canonicalFromProviderId("chat", providerModelId)
  if (!modelId) {
    // 没登记价格的模型不该悄悄免费,但文本是**后置**结算 —— 这时候拦已经太晚了。
    // 所以只能记一条明显的日志,让它在下一次核对价目表时被发现
    console.error(`[credits] 文本模型未登记价格,本轮没收费:${providerModelId}`)
    return
  }

  const { tokensIn, tokensOut } = readUsage(usage)
  if (tokensIn === 0 && tokensOut === 0) return // 拿不到用量就不收

  try {
    await settleTextUsage({
      userId: billing.userId,
      projectId: billing.projectId,
      modelId,
      tokensIn,
      tokensOut,
    })
  } catch (e) {
    console.error("[credits] 文本结算失败", e)
  }
}
