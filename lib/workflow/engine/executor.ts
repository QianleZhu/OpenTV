// 工作流执行引擎核心(D1/D3):确定性 DAG 调度器,进程内运行、可搬进 worker。
// 语义:哪个节点的输入齐了就跑哪个;逐节点落 RunStep;失败级联 skipped;
// 断点续跑 = 跳过已 succeeded 的 step;取消在波次间生效。DB 是唯一事实源。

import { workflowGraphSchema, type WorkflowGraph } from "../graph"
import { emitRunEvent } from "./events"
import { executeNode } from "./execute-node"
import type { ExecutionContext } from "../node-spec"

export type RunRow = {
  id: string
  status: string
  graphSnapshot: unknown
  inputParams: unknown
  /// 产物转存 OSS 时用于组 key(prisma 全行返回时自然带上;测试假库可省略)
  projectId?: string
  /// 人工微调的输入覆盖 { [nodeId]: { [port]: 值 } };装配输入时叠加
  nodeOverrides?: unknown
}

export type StepRow = {
  nodeId: string
  status: string
  output: unknown
}

/// 引擎需要的最小数据库接口(测试注入内存假库,生产传 prisma)
export type EngineDatabase = {
  workflowRun: {
    findUnique(args: unknown): Promise<RunRow | null>
    update(args: unknown): Promise<unknown>
  }
  runStep: {
    findMany(args: unknown): Promise<StepRow[]>
    upsert(args: unknown): Promise<unknown>
  }
}

export type ExecuteFn = (
  nodeType: string,
  context: ExecutionContext,
  nodeId: string,
) => Promise<Record<string, unknown>>

export type EngineOptions = {
  /// 换掉执行器(测试注入);默认走 executeNode(真 AI 优先、桩回落)
  execute?: ExecuteFn
  /// 每个节点执行前的额外延时(测试用);桩的模拟耗时在 execute-node 内部
  stepDelayMs?: number
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function stepKey(runId: string, nodeId: string) {
  return { runId_nodeId: { runId, nodeId } }
}

export async function executeRun(
  runId: string,
  database: EngineDatabase,
  options: EngineOptions = {},
) {
  const run = await database.workflowRun.findUnique({ where: { id: runId } })
  if (!run || run.status === "canceled") return

  const execute: ExecuteFn =
    options.execute ??
    ((type, context, nodeId) =>
      executeNode(type, context, {
        projectId: run.projectId ?? "unknown",
        runId,
        nodeId,
      }))

  const parsed = workflowGraphSchema.safeParse(run.graphSnapshot)
  if (!parsed.success) {
    await finishRun(database, runId, "failed", "图快照结构不合法")
    return
  }
  const graph: WorkflowGraph = parsed.data
  const inputParams =
    run.inputParams && typeof run.inputParams === "object"
      ? (run.inputParams as Record<string, unknown>)
      : {}
  // 人工微调的输入覆盖:{ [nodeId]: { [port]: 值 } }
  const nodeOverrides =
    run.nodeOverrides && typeof run.nodeOverrides === "object"
      ? (run.nodeOverrides as Record<string, Record<string, unknown>>)
      : {}

  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]))
  const incomingEdges = new Map<string, WorkflowGraph["edges"]>()
  for (const node of graph.nodes) incomingEdges.set(node.id, [])
  for (const edge of graph.edges) incomingEdges.get(edge.target)?.push(edge)

  /* 断点续跑:已 succeeded 的 step 直接算完成,产物复用 */
  const existingSteps = await database.runStep.findMany({ where: { runId } })
  const done = new Set<string>()
  const outputs = new Map<string, Record<string, unknown>>()
  for (const step of existingSteps) {
    if (step.status === "succeeded") {
      done.add(step.nodeId)
      outputs.set(step.nodeId, (step.output ?? {}) as Record<string, unknown>)
    }
  }

  const total = graph.nodes.length
  const pending = new Set(
    graph.nodes.map((n) => n.id).filter((id) => !done.has(id)),
  )

  const progressOf = () => Math.round((done.size / Math.max(total, 1)) * 100)

  await database.workflowRun.update({
    where: { id: runId },
    data: { status: "running", startedAt: new Date(), error: null, progress: progressOf() },
  })
  emitRunEvent(runId, { type: "run", status: "running", progress: progressOf() })

  while (pending.size > 0) {
    /* 取消检查(波次间生效) */
    const current = await database.workflowRun.findUnique({ where: { id: runId } })
    if (current?.status === "canceled") {
      await database.workflowRun.update({
        where: { id: runId },
        data: { finishedAt: new Date() },
      })
      emitRunEvent(runId, { type: "run", status: "canceled", progress: progressOf() })
      return
    }

    /* 就绪 = 所有入边的上游都已完成 */
    const ready = [...pending].filter((id) =>
      (incomingEdges.get(id) ?? []).every((e) => done.has(e.source)),
    )
    if (ready.length === 0) {
      await markRemaining(database, runId, pending, "skipped")
      await finishRun(database, runId, "failed", "图无法继续推进(存在环或断裂的依赖)")
      return
    }

    /* 本波次并行执行 */
    const results = await Promise.allSettled(
      ready.map(async (nodeId) => {
        const node = nodeById.get(nodeId)
        if (!node) throw new Error(`节点 ${nodeId} 不在图中`)

        const inputs: Record<string, unknown> = {}
        for (const edge of incomingEdges.get(nodeId) ?? []) {
          inputs[edge.targetPort] = outputs.get(edge.source)?.[edge.sourcePort]
        }
        // 人工微调:叠加该节点的输入覆盖(改后的值优先于上游产物)
        Object.assign(inputs, nodeOverrides[nodeId] ?? {})
        const context: ExecutionContext = {
          inputs,
          config: node.config ?? {},
          inputParams,
        }

        await database.runStep.upsert({
          where: stepKey(runId, nodeId),
          create: {
            runId,
            nodeId,
            nodeType: node.type,
            status: "running",
            input: inputs,
            startedAt: new Date(),
            error: null,
          },
          update: { status: "running", input: inputs, startedAt: new Date(), error: null },
        })
        emitRunEvent(runId, { type: "step", nodeId, status: "running" })

        const delay = options.stepDelayMs ?? 0
        if (delay > 0) await sleep(delay)

        try {
          const output = await execute(node.type, context, nodeId)
          await database.runStep.upsert({
            where: stepKey(runId, nodeId),
            create: {
              runId,
              nodeId,
              nodeType: node.type,
              status: "succeeded",
              input: inputs,
              output,
              finishedAt: new Date(),
            },
            update: { status: "succeeded", output, finishedAt: new Date() },
          })
          emitRunEvent(runId, { type: "step", nodeId, status: "succeeded", output })
          return { nodeId, output }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          await database.runStep.upsert({
            where: stepKey(runId, nodeId),
            create: {
              runId,
              nodeId,
              nodeType: node.type,
              status: "failed",
              input: inputs,
              error: message,
              finishedAt: new Date(),
            },
            update: { status: "failed", error: message, finishedAt: new Date() },
          })
          emitRunEvent(runId, { type: "step", nodeId, status: "failed", error: message })
          throw error
        }
      }),
    )

    let failureMessage: string | null = null
    results.forEach((result, i) => {
      const nodeId = ready[i]
      if (result.status === "fulfilled") {
        done.add(nodeId)
        outputs.set(nodeId, result.value.output)
        pending.delete(nodeId)
      } else {
        pending.delete(nodeId)
        failureMessage =
          result.reason instanceof Error ? result.reason.message : String(result.reason)
      }
    })

    if (failureMessage) {
      await markRemaining(database, runId, pending, "skipped")
      await finishRun(database, runId, "failed", failureMessage, progressOf())
      return
    }

    await database.workflowRun.update({
      where: { id: runId },
      data: { progress: progressOf() },
    })
    emitRunEvent(runId, { type: "run", status: "running", progress: progressOf() })
  }

  await database.workflowRun.update({
    where: { id: runId },
    data: { status: "succeeded", progress: 100, finishedAt: new Date() },
  })
  emitRunEvent(runId, { type: "run", status: "succeeded", progress: 100 })
}

/* 把尚未执行的节点标记为 skipped(失败级联/死锁清场) */
async function markRemaining(
  database: EngineDatabase,
  runId: string,
  pending: Set<string>,
  status: "skipped",
) {
  for (const nodeId of pending) {
    await database.runStep.upsert({
      where: stepKey(runId, nodeId),
      create: { runId, nodeId, nodeType: "unknown", status },
      update: { status },
    })
    emitRunEvent(runId, { type: "step", nodeId, status })
  }
  pending.clear()
}

async function finishRun(
  database: EngineDatabase,
  runId: string,
  status: "failed",
  error: string,
  progress?: number,
) {
  await database.workflowRun.update({
    where: { id: runId },
    data: { status, error, finishedAt: new Date(), ...(progress !== undefined ? { progress } : {}) },
  })
  emitRunEvent(runId, { type: "run", status, progress: progress ?? 0, error })
}
