import { describe, expect, it } from "vitest"
import type { Edge, Node } from "@xyflow/react"
import type { Delta, Graph } from "./delta"
import { EditConflict } from "./merge-fields"
import { rebase } from "./rebase"
import { enqueueProjectWrite } from "./submit"

const emptyDelta = (): Delta => ({
  nodes: { upsert: [], remove: [] },
  edges: { upsert: [], remove: [] },
})

describe("rebase", () => {
  it("同节点移动位置与修改提示词可同时保留，且不混合双方坐标", () => {
    const baseNode: Node = { id: "n1", type: "image", position: { x: 100, y: 100 }, data: { prompt: "女孩" } }
    const base: Graph = { nodes: [baseNode], edges: [] }
    const remote: Graph = { nodes: [{ ...baseNode, data: { prompt: "白裙女孩" } }], edges: [] }
    const localChange: Delta = {
      ...emptyDelta(),
      nodes: { upsert: [{ ...baseNode, position: { x: 500, y: 300 } }], remove: [] },
    }
    const merged = rebase(base, localChange, remote)
    expect(merged.graph.nodes[0]).toMatchObject({ position: { x: 500, y: 300 }, data: { prompt: "白裙女孩" } })

    const bothMovedRemote: Graph = { nodes: [{ ...baseNode, position: { x: 100, y: 200 } }], edges: [] }
    expect(() => rebase(base, localChange, bothMovedRemote)).toThrow(EditConflict)
  })

  it("删除与远端编辑冲突、重复删除幂等，且阻止在已删节点上留下悬空边或孤儿父节点", () => {
    const n1: Node = { id: "n1", type: "image", position: { x: 0, y: 0 }, data: { title: "旧" } }
    const n2: Node = { id: "n2", type: "video", position: { x: 200, y: 0 }, data: {} }
    const base: Graph = { nodes: [n1, n2], edges: [] }

    // 远端改了 n1 标题，本地试图删 n1 → 冲突
    const remoteEdited: Graph = { nodes: [{ ...n1, data: { title: "新" } }, n2], edges: [] }
    const removeN1: Delta = { ...emptyDelta(), nodes: { upsert: [], remove: ["n1"] } }
    expect(() => rebase(base, removeN1, remoteEdited)).toThrow(EditConflict)

    // 远端已删 n1，本地重复删 n1 → 幂等不报错
    const remoteDeleted: Graph = { nodes: [n2], edges: [] }
    expect(rebase(base, removeN1, remoteDeleted).graph.nodes.map(n => n.id)).toEqual(["n2"])

    // 远端给 n1 新增了边，本地试图删 n1 → 冲突
    const edge: Edge = { id: "e1", source: "n1", target: "n2" }
    expect(() => rebase(base, removeN1, { nodes: [n1, n2], edges: [edge] })).toThrow(EditConflict)

    // 远端删了组节点 g1，本地在 g1 下新增子节点 → 孤儿父节点冲突
    const group: Node = { id: "g1", type: "shotGroup", position: { x: 0, y: 0 }, data: {} }
    const addChild: Delta = {
      ...emptyDelta(),
      nodes: { upsert: [{ id: "c1", type: "image", parentId: "g1", position: { x: 10, y: 10 }, data: {} }], remove: [] },
    }
    expect(() => rebase({ nodes: [group], edges: [] }, addChild, { nodes: [], edges: [] })).toThrow(EditConflict)
  })

  it("合并后模型与时长/分辨率组合不合法时拒绝静默落库", () => {
    // 远端未动 duration=20，本地把模型切换成仅支持 4-15s 的 seedance-2.0-mini → 联合校验冲突
    const baseNode: Node = {
      id: "v1",
      type: "video",
      position: { x: 0, y: 0 },
      data: { model: "wan-3.0", duration: 20, aspectRatio: "16:9", quality: "720p" },
    }
    const base: Graph = { nodes: [baseNode], edges: [] }
    const remote: Graph = { nodes: [{ ...baseNode, data: { ...baseNode.data, prompt: "加雨景" } }], edges: [] }
    const switchModel: Delta = {
      ...emptyDelta(),
      nodes: { upsert: [{ ...baseNode, data: { ...baseNode.data, model: "seedance-2.0-mini" } }], remove: [] },
    }
    expect(() => rebase(base, switchModel, remote)).toThrow(EditConflict)
  })
})

describe("enqueueProjectWrite", () => {
  it("同项目按序执行且单项失败不阻塞后续任务，不同项目并行", async () => {
    const order: string[] = []
    const p1 = enqueueProjectWrite("proj-a", async () => {
      await new Promise(r => setTimeout(r, 20))
      order.push("a1")
      throw new Error("boom")
    })
    const p2 = enqueueProjectWrite("proj-a", async () => {
      order.push("a2")
      return "ok"
    })
    const p3 = enqueueProjectWrite("proj-b", async () => {
      order.push("b1")
      return "b"
    })
    await expect(p1).rejects.toThrow("boom")
    await expect(p2).resolves.toBe("ok")
    await expect(p3).resolves.toBe("b")
    expect(order.indexOf("a1")).toBeLessThan(order.indexOf("a2"))
    expect(order[0]).toBe("b1")
  })
})
