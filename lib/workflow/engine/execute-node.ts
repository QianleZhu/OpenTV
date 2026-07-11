// 执行器选择(D3):配了 EVOLINK_API_KEY 且该节点类型有真执行器 → 走真实 AI;
// 否则回落桩——开发/演示不被 key 阻塞,拔掉 key 一切照常。

import { getEvolinkClient, isEvolinkConfigured } from "@/lib/ai/evolink"
import { executeNodeStub, type ExecutionContext, type NodeExecutor } from "./executors"
import { createRealExecutors } from "./real-executors"

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

let realExecutors: Partial<Record<string, NodeExecutor>> | null = null

function getRealExecutors() {
  if (!realExecutors) {
    realExecutors = createRealExecutors(getEvolinkClient())
  }
  return realExecutors
}

export async function executeNode(
  nodeType: string,
  context: ExecutionContext,
): Promise<Record<string, unknown>> {
  if (isEvolinkConfigured()) {
    const real = getRealExecutors()[nodeType]
    if (real) return real(context) // 真调用自带耗时,不加模拟延时
  }

  await sleep(800 + Math.random() * 1400) // 桩模拟真实耗时,画布上能看到推进节奏
  return executeNodeStub(nodeType, context)
}
