// 请求级的**计费上下文**:这次生成算谁的钱、算不算钱。
//
// 为什么又是 AsyncLocalStorage:和 lib/ai/credentials.ts 一模一样的理由 ——
// 扣费点(网关的 createImageTask / createVideoTask)埋在 LangGraph 节点、后台任务里,
// 沿途加参数会污染十来个签名,而且漏传一处就静默不计费(白送,还没人发现)。
//
// 这里**不 import prisma、不 import server-only**:它只是个上下文容器,
// 要让网关装饰器和纯逻辑都能引它而不背上数据库依赖。

import { AsyncLocalStorage } from "node:async_hooks"

export type BillingContext =
  /// 用户绑了自己的密钥 —— 烧他自己账户的额度,我们不收积分
  | { mode: "own-key" }
  /// 走平台密钥 —— 按积分扣费
  | { mode: "credits"; userId: string; projectId?: string }

const storage = new AsyncLocalStorage<BillingContext>()

export function runWithBilling<T>(context: BillingContext, fn: () => T): T {
  return storage.run(context, fn)
}

/// 当前计费上下文。**不在上下文里时返回 undefined** —— 装饰器据此放行
/// (脚本、集成测试、定时任务这些没有「谁付费」的场景)
export function currentBilling(): BillingContext | undefined {
  return storage.getStore()
}
