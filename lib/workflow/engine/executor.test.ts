import { describe, expect, it, vi } from "vitest"
import { executeRun, type EngineDatabase, type RunRow } from "./executor"
import type { WorkflowGraph } from "../graph"

/* ---------------- 内存假库 ---------------- */

type StepRecord = {
  runId: string
  nodeId: string
  nodeType: string
  status: string
  input?: unknown
  output?: unknown
  error?: string | null
}

function fakeDb(graph: WorkflowGraph, seedSteps: StepRecord[] = []) {
  const run: RunRow & Record<string, unknown> = {
    id: "run-1",
    status: "queued",
    graphSnapshot: graph,
    inputParams: { topic: "测试主题" },
  }
  const steps = new Map(seedSteps.map((s) => [s.nodeId, { ...s }]))

  const database: EngineDatabase = {
    workflowRun: {
      async findUnique() {
        return { ...run }
      },
      async update(args) {
        const data = (args as { data: Record<string, unknown> }).data
        Object.assign(run, data)
        return run
      },
    },
    runStep: {
      async findMany() {
        return [...steps.values()].map((s) => ({
          nodeId: s.nodeId,
          status: s.status,
          output: s.output,
        }))
      },
      async upsert(args) {
        const { where, create, update } = args as {
          where: { runId_nodeId: { nodeId: string } }
          create: StepRecord
          update: Partial<StepRecord>
        }
        const key = where.runId_nodeId.nodeId
        const existing = steps.get(key)
        if (existing) Object.assign(existing, update)
        else steps.set(key, { ...create })
        return steps.get(key)
      },
    },
  }
  return { database, run, steps }
}

function graphOf(
  nodes: { id: string; type?: string }[],
  edges: [string, string][],
): WorkflowGraph {
  return {
    nodes: nodes.map((n) => ({ id: n.id, type: n.type ?? "stub" })),
    edges: edges.map(([source, target], i) => ({
      id: `e${i}`,
      source,
      sourcePort: "out",
      target,
      targetPort: "in",
    })),
  }
}

const instantExecute = async () => ({ out: "value" })

/* ---------------- 行为 ---------------- */

describe("executeRun", () => {
  it("runs a linear graph in dependency order and succeeds", async () => {
    const order: string[] = []
    const { database, run, steps } = fakeDb(
      graphOf([{ id: "a" }, { id: "b" }, { id: "c" }], [["a", "b"], ["b", "c"]]),
    )

    await executeRun("run-1", database, {
      stepDelayMs: 0,
      execute: async (nodeType, ctx, nodeId) => {
        order.push(nodeId)
        return { out: `${nodeId}-out` }
      },
    })

    expect(order).toEqual(["a", "b", "c"])
    expect(run.status).toBe("succeeded")
    expect(run.progress).toBe(100)
    expect([...steps.values()].every((s) => s.status === "succeeded")).toBe(true)
  })

  it("wires upstream output onto the downstream input port", async () => {
    const seen: Record<string, unknown> = {}
    const { database } = fakeDb(graphOf([{ id: "a" }, { id: "b" }], [["a", "b"]]))

    await executeRun("run-1", database, {
      stepDelayMs: 0,
      execute: async (_type, ctx, nodeId) => {
        seen[nodeId] = ctx.inputs
        return { out: `${nodeId}-payload` }
      },
    })

    expect(seen.b).toEqual({ in: "a-payload" })
  })

  it("executes independent branches of a fan-out concurrently", async () => {
    const { database } = fakeDb(
      graphOf([{ id: "a" }, { id: "b" }, { id: "c" }], [["a", "b"], ["a", "c"]]),
    )

    // b 等 c 也开始才继续:若引擎串行执行,这里会死锁超时
    let releaseB: () => void = () => {}
    const bothStarted = new Promise<void>((r) => (releaseB = r))

    await executeRun("run-1", database, {
      stepDelayMs: 0,
      execute: async (_t, _ctx, nodeId) => {
        if (nodeId === "b") await bothStarted
        if (nodeId === "c") releaseB()
        return { out: "x" }
      },
    })
  }, 3000)

  it("marks downstream skipped and the run failed when a node throws", async () => {
    const { database, run, steps } = fakeDb(
      graphOf([{ id: "a" }, { id: "b" }, { id: "c" }], [["a", "b"], ["b", "c"]]),
    )

    await executeRun("run-1", database, {
      stepDelayMs: 0,
      execute: async (_t, _ctx, nodeId) => {
        if (nodeId === "b") throw new Error("b 炸了")
        return { out: "x" }
      },
    })

    expect(run.status).toBe("failed")
    expect(steps.get("a")?.status).toBe("succeeded")
    expect(steps.get("b")?.status).toBe("failed")
    expect(steps.get("b")?.error).toContain("b 炸了")
    expect(steps.get("c")?.status).toBe("skipped")
  })

  it("resumes by skipping already-succeeded steps and reusing their output", async () => {
    const execute = vi.fn(async (_t: string, ctx: { inputs: Record<string, unknown> }, nodeId: string) => {
      return { out: `${nodeId}-fresh` }
    })
    const { database } = fakeDb(
      graphOf([{ id: "a" }, { id: "b" }], [["a", "b"]]),
      [
        {
          runId: "run-1",
          nodeId: "a",
          nodeType: "stub",
          status: "succeeded",
          output: { out: "a-cached" },
        },
      ],
    )

    await executeRun("run-1", database, { execute, stepDelayMs: 0 })

    expect(execute).toHaveBeenCalledTimes(1)
    expect(execute.mock.calls[0][2]).toBe("b")
    expect(execute.mock.calls[0][1].inputs).toEqual({ in: "a-cached" })
  })

  it("stops between waves when the run is canceled", async () => {
    const { database, run } = fakeDb(
      graphOf([{ id: "a" }, { id: "b" }], [["a", "b"]]),
    )
    const executed: string[] = []

    await executeRun("run-1", database, {
      stepDelayMs: 0,
      execute: async (_t, _ctx, nodeId) => {
        executed.push(nodeId)
        run.status = "canceled" // 第一波执行期间外部取消
        return { out: "x" }
      },
    })

    expect(executed).toEqual(["a"])
    expect(run.status).toBe("canceled")
  })

  it("fails a graph that can never make progress (cycle)", async () => {
    const { database, run } = fakeDb(
      graphOf([{ id: "a" }, { id: "b" }], [["a", "b"], ["b", "a"]]),
    )

    await executeRun("run-1", database, { execute: instantExecute, stepDelayMs: 0 })

    expect(run.status).toBe("failed")
    expect(String(run.error)).toContain("推进")
  })
})
