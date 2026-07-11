import { describe, expect, it } from "vitest"
import { validateGraph } from "./graph"
import {
  buildDefaultGraph,
  DEFAULT_WORKFLOW_NAME,
  getOrCreateDefaultWorkflow,
  type DefaultWorkflowDatabase,
} from "./default-workflow"

describe("buildDefaultGraph", () => {
  const graph = buildDefaultGraph()

  it("passes graph validation (seed must never rot)", () => {
    expect(validateGraph(graph)).toEqual({ ok: true })
  })

  it("starts from the inspiration input and ends at publish", () => {
    const types = graph.nodes.map((n) => n.type)
    expect(types).toContain("inspiration_input")
    expect(types).toContain("publish")
  })

  it("demonstrates fan-out: script text feeds two consumers", () => {
    const fromScriptText = graph.edges.filter(
      (e) => e.source === "script" && e.sourcePort === "text",
    )
    expect(fromScriptText.length).toBeGreaterThanOrEqual(2)
  })

  it("positions every node for the canvas", () => {
    for (const node of graph.nodes) {
      expect(node.position).toBeDefined()
    }
  })
})

function fakeDatabase(existing: { id: string; graph: unknown } | null) {
  const calls: { created?: unknown } = {}
  const database: DefaultWorkflowDatabase = {
    workflowDefinition: {
      async findFirst() {
        return existing
      },
      async create(args) {
        calls.created = args
        return { id: "wf-new", graph: buildDefaultGraph() }
      },
    },
  }
  return { database, calls }
}

describe("getOrCreateDefaultWorkflow", () => {
  it("returns the existing workflow untouched", async () => {
    const existing = { id: "wf-1", graph: { nodes: [], edges: [] } }
    const { database, calls } = fakeDatabase(existing)
    const result = await getOrCreateDefaultWorkflow(
      { projectId: "p1", createdById: "u1" },
      database,
    )
    expect(result.id).toBe("wf-1")
    expect(calls.created).toBeUndefined()
  })

  it("creates a seeded default workflow when none exists", async () => {
    const { database, calls } = fakeDatabase(null)
    const result = await getOrCreateDefaultWorkflow(
      { projectId: "p1", createdById: "u1" },
      database,
    )
    expect(result.id).toBe("wf-new")
    expect(calls.created).toBeDefined()
    const data = (calls.created as { data: { name: string } }).data
    expect(data.name).toBe(DEFAULT_WORKFLOW_NAME)
  })
})
