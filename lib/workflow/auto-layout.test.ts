import { describe, expect, it } from "vitest"
import { autoLayout } from "./auto-layout"
import type { WorkflowGraph } from "./graph"

const node = (id: string, type = "agent") => ({ id, type, config: {} })
const edge = (source: string, target: string) => ({
  id: `${source}->${target}`,
  source,
  sourcePort: "output",
  target,
  targetPort: "input",
})

describe("autoLayout", () => {
  it("按拓扑分层排成从左到右的列(链)", () => {
    const g: WorkflowGraph = {
      nodes: [node("a"), node("b"), node("c"), node("d")],
      edges: [edge("a", "b"), edge("b", "c"), edge("c", "d")],
    }
    const out = autoLayout(g)
    const x = Object.fromEntries(out.nodes.map((n) => [n.id, n.position!.x]))
    expect(x.a).toBeLessThan(x.b)
    expect(x.b).toBeLessThan(x.c)
    expect(x.c).toBeLessThan(x.d)
  })

  it("同层节点同列、纵向错开不重叠(菱形)", () => {
    const g: WorkflowGraph = {
      nodes: [node("a"), node("b"), node("c"), node("d")],
      edges: [edge("a", "b"), edge("a", "c"), edge("b", "d"), edge("c", "d")],
    }
    const out = autoLayout(g)
    const p = Object.fromEntries(out.nodes.map((n) => [n.id, n.position!]))
    // b、c 同层 → 同一 x
    expect(p.b.x).toBe(p.c.x)
    // 纵向必须错开(不重叠)
    expect(p.b.y).not.toBe(p.c.y)
    expect(Math.abs(p.b.y - p.c.y)).toBeGreaterThan(80)
    // d 是最后一层,x 最大
    expect(p.d.x).toBeGreaterThan(p.b.x)
    // a 在最左
    expect(p.a.x).toBeLessThan(p.b.x)
  })

  it("多个入口(无入边)节点在第 0 列纵向堆叠", () => {
    const g: WorkflowGraph = {
      nodes: [node("s1"), node("s2"), node("mid"), node("out")],
      edges: [edge("s1", "mid"), edge("s2", "mid"), edge("mid", "out")],
    }
    const out = autoLayout(g)
    const p = Object.fromEntries(out.nodes.map((n) => [n.id, n.position!]))
    expect(p.s1.x).toBe(p.s2.x) // 两个入口同列
    expect(p.s1.y).not.toBe(p.s2.y) // 但错开
    expect(p.out.x).toBeGreaterThan(p.mid.x)
  })

  it("坐标必是有限数(有环也不崩)", () => {
    const g: WorkflowGraph = {
      nodes: [node("a"), node("b")],
      edges: [edge("a", "b"), edge("b", "a")], // 人为环
    }
    const out = autoLayout(g)
    for (const n of out.nodes) {
      expect(Number.isFinite(n.position!.x)).toBe(true)
      expect(Number.isFinite(n.position!.y)).toBe(true)
    }
  })
})
