import { expect, it } from "vitest"
import { mergeGraph } from "./delta"
import { batchSchema } from "./delta-schema"

const child = { id: "child", position: { x: 20, y: 40 }, data: { title: "分镜" } }
const parent = { ...child, id: "parent" }
const edge = { id: "link", source: "parent", target: "child" }
const batch = {
  batchId: "b", baseVersion: null,
  nodes: { upsert: [parent, { ...child, parentId: "parent", selected: true }], remove: [] },
  edges: { upsert: [edge], remove: [] },
}

it("同批创建父组和子节点，脱组后清理旧字段和悬空边", () => {
  const created = mergeGraph({ nodes: [], edges: [] }, batchSchema.parse(batch))
  expect(created.nodes.map(n => n.id)).toEqual(["parent", "child"])
  expect(created.nodes[1]).not.toHaveProperty("selected")
  expect(mergeGraph(created, {
    nodes: { upsert: [child], remove: ["parent"] },
    edges: { upsert: [], remove: [] },
  })).toEqual({ nodes: [child], edges: [] })
})

it("支持显式顺序，拒绝缺失的端点与同批冲突操作", () => {
  const graph = { nodes: [parent, child], edges: [] }
  expect(mergeGraph(graph, {
    nodes: { upsert: [], remove: [], order: ["child", "parent"] }, edges: batch.edges,
  }).nodes).toEqual([child, parent])
  expect(() => mergeGraph(graph, { nodes: { upsert: [], remove: ["child"] }, edges: batch.edges })).toThrow()
  expect(batchSchema.safeParse({ ...batch, nodes: { ...batch.nodes, remove: ["child"] } }).success).toBe(false)
})
