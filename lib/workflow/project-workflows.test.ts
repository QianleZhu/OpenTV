import { describe, expect, it } from "vitest"
import { DEFAULT_WORKFLOW_NAME } from "./default-workflow"
import {
  createWorkflow,
  deleteWorkflow,
  listWorkflows,
  renameWorkflow,
  resolveWorkflowId,
  resolveWorkflowSelection,
  type WorkflowStoreDatabase,
} from "./project-workflows"

type Row = {
  id: string
  projectId: string
  name: string
  graph: unknown
  createdAt: number
  deletedAt: number | null
}

/// 内存假库:只实现这一层用到的 where/orderBy/select 语义
function makeDb(seed: Array<Partial<Row>> = []) {
  let seq = 0
  const rows: Row[] = seed.map((r) => ({
    id: r.id ?? `seed-${++seq}`,
    projectId: r.projectId ?? "p1",
    name: r.name ?? "工作流",
    graph: r.graph ?? { nodes: [], edges: [] },
    createdAt: r.createdAt ?? seq,
    deletedAt: r.deletedAt ?? null,
  }))

  const pick = (row: Row, select: Record<string, boolean>) =>
    Object.fromEntries(Object.keys(select).map((k) => [k, row[k as keyof Row]]))

  const matches = (row: Row, where: { projectId?: string; id?: string }) =>
    row.deletedAt === null &&
    (where.projectId === undefined || row.projectId === where.projectId) &&
    (where.id === undefined || row.id === where.id)

  const db: WorkflowStoreDatabase = {
    workflowDefinition: {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      async findMany(args: any) {
        return rows
          .filter((r) => matches(r, args.where))
          .sort((a, b) => a.createdAt - b.createdAt)
          .map((r) => pick(r, args.select)) as never
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      async findFirst(args: any) {
        const found = rows
          .filter((r) => matches(r, args.where))
          .sort((a, b) => a.createdAt - b.createdAt)[0]
        return found ? (pick(found, args.select) as never) : null
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      async create(args: any) {
        const row: Row = {
          id: `wf-${++seq}`,
          projectId: args.data.projectId,
          name: args.data.name,
          graph: args.data.graph,
          createdAt: seq,
          deletedAt: null,
        }
        rows.push(row)
        return pick(row, args.select) as never
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      async update(args: any) {
        const row = rows.find((r) => r.id === args.where.id)!
        Object.assign(row, args.data)
        return pick(row, args.select) as never
      },
    },
  }
  return { db, rows }
}

describe("resolveWorkflowSelection", () => {
  it("seeds a default workflow when the project has none", async () => {
    const { db, rows } = makeDb()
    const { workflows, selected } = await resolveWorkflowSelection(
      { projectId: "p1", createdById: "u1" },
      db,
    )
    expect(rows).toHaveLength(1)
    expect(workflows).toHaveLength(1)
    expect(workflows[0].name).toBe(DEFAULT_WORKFLOW_NAME)
    expect(selected.id).toBe(workflows[0].id)
    expect(selected.graph).toBeDefined()
  })

  it("selects the requested workflow when it belongs to the project", async () => {
    const { db } = makeDb([
      { id: "a", name: "A", createdAt: 1 },
      { id: "b", name: "B", createdAt: 2 },
    ])
    const { selected } = await resolveWorkflowSelection(
      { projectId: "p1", createdById: "u1", requestedId: "b" },
      db,
    )
    expect(selected.id).toBe("b")
  })

  it("falls back to the first workflow when the requested id is foreign/invalid", async () => {
    const { db } = makeDb([
      { id: "a", name: "A", createdAt: 1 },
      { id: "b", name: "B", createdAt: 2 },
    ])
    const { selected } = await resolveWorkflowSelection(
      { projectId: "p1", createdById: "u1", requestedId: "nope" },
      db,
    )
    expect(selected.id).toBe("a")
  })
})

describe("resolveWorkflowId", () => {
  it("returns the requested id when it belongs to the project", async () => {
    const { db } = makeDb([{ id: "a", createdAt: 1 }, { id: "b", createdAt: 2 }])
    expect(await resolveWorkflowId({ projectId: "p1", requestedId: "b" }, db)).toBe("b")
  })

  it("falls back to the earliest workflow for a foreign id", async () => {
    const { db } = makeDb([{ id: "a", createdAt: 1 }, { id: "b", createdAt: 2 }])
    expect(await resolveWorkflowId({ projectId: "p1", requestedId: "x" }, db)).toBe("a")
  })

  it("returns null when the project has no workflows", async () => {
    const { db } = makeDb()
    expect(await resolveWorkflowId({ projectId: "p1" }, db)).toBeNull()
  })
})

describe("createWorkflow / renameWorkflow / listWorkflows", () => {
  it("creates a seeded workflow and lists it in order", async () => {
    const { db } = makeDb([{ id: "a", name: "A", createdAt: 1 }])
    const created = await createWorkflow(
      { projectId: "p1", createdById: "u1", name: "新剧本" },
      db,
    )
    expect(created.name).toBe("新剧本")
    const list = await listWorkflows("p1", db)
    expect(list.map((w) => w.name)).toEqual(["A", "新剧本"])
  })

  it("renames a workflow that belongs to the project", async () => {
    const { db } = makeDb([{ id: "a", name: "旧名", createdAt: 1 }])
    const renamed = await renameWorkflow(
      { projectId: "p1", workflowId: "a", name: "新名" },
      db,
    )
    expect(renamed?.name).toBe("新名")
  })

  it("refuses to rename a workflow from another project", async () => {
    const { db } = makeDb([{ id: "a", name: "别人的", projectId: "other", createdAt: 1 }])
    const renamed = await renameWorkflow(
      { projectId: "p1", workflowId: "a", name: "改" },
      db,
    )
    expect(renamed).toBeNull()
  })

  it("软删:归属校验 + 从列表消失;越权/已删返回 null", async () => {
    const { db } = makeDb([
      { id: "w1", name: "A", createdAt: 1 },
      { id: "w2", name: "B", createdAt: 2 },
    ])
    // 不存在 / 越权 → null
    expect(await deleteWorkflow({ projectId: "p1", workflowId: "nope" }, db)).toBeNull()
    expect(await deleteWorkflow({ projectId: "other", workflowId: "w1" }, db)).toBeNull()
    // 删 w1 → 从列表消失
    expect(await deleteWorkflow({ projectId: "p1", workflowId: "w1" }, db)).toEqual({ id: "w1" })
    expect((await listWorkflows("p1", db)).map((w) => w.id)).toEqual(["w2"])
    // 已删的再删 → null(deletedAt 已非空)
    expect(await deleteWorkflow({ projectId: "p1", workflowId: "w1" }, db)).toBeNull()
  })
})
