// @vitest-environment jsdom
import React, { Profiler } from "react"
import { act, cleanup, render } from "@testing-library/react"
import { ReactFlowProvider } from "@xyflow/react"
import { afterEach, expect, it, vi } from "vitest"
import { CanvasContext, useCanvasStore } from "../canvas-context"
import { createCanvasStore } from "./canvas-store"
import "fake-indexeddb/auto"
import { createCanvasSync } from "./canvas-sync"
import { delta, dirty } from "./pending-diff"

/// 两个项目使用相同节点 ID，验证图操作不会跨实例传播。
function createProject(projectId = "a") {
  return createCanvasStore({
    userId: "tester", projectId, projectName: projectId, graphVersion: "v1",
    initialGraph: { nodes: [{ id: "n", position: { x: 0, y: 0 }, data: {}, selected: true }], edges: [] },
  })
}

/// 模拟只读取选择结果的面板，使用真实订阅与保存逻辑。
function Selection() {
  return <span>{useCanvasStore(s => s.selectedNodeIds).join(",")}</span>
}

/// 用独立的实例挂载画布消费者。
function mount(store: ReturnType<typeof createProject>, onRender = vi.fn()) {
  return render(
    <CanvasContext.Provider value={store}>
      <ReactFlowProvider>
        <Profiler id="selection" onRender={onRender}><Selection /></Profiler>
      </ReactFlowProvider>
    </CanvasContext.Provider>,
  )
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it("批量插入只发布一次，脱组和删除保持节点、连线及选择一致", () => {
  const store = createProject()
  const other = createProject("b")
  const changed = vi.fn()
  store.subscribe(changed)
  const graph = store.getState().graph
  graph.insertGraph({ id: "child", parentId: "n", position: { x: 1, y: 1 }, data: {} },
    [{ id: "edge", source: "n", target: "child" }])
  expect(changed).toHaveBeenCalledTimes(1)
  graph.detachNode("child", { x: 100, y: 50 })
  expect(graph.getNode("child")).toMatchObject({ parentId: undefined, position: { x: 100, y: 50 } })
  graph.removeNode("n")
  graph.updateNodeData("n", { url: "late" })
  expect(graph.getNode("n")).toBeUndefined()
  expect(graph.getEdges()).toEqual([])
  expect(store.getState().selectedNodeIds).toEqual([])
  expect(other.getState().selectedNodeIds).toEqual(["n"])
})

it("连续拖动不提交选择面板渲染，取消选择时更新", () => {
  const store = createProject()
  const rendered = vi.fn()
  const view = mount(store, rendered)
  rendered.mockClear()
  const { onNodesChange } = store.getState().graph
  for (let x = 1; x <= 20; x++) {
    act(() => onNodesChange([{ type: "position", id: "n", position: { x, y: 0 } }]))
  }
  expect(rendered).not.toHaveBeenCalled()
  act(() => onNodesChange([{ type: "select", id: "n", selected: false }]))
  expect(view.container.textContent).toBe("")
  expect(rendered).toHaveBeenCalledTimes(1)
})

// 连续收到相同位置时跳过通知，不影响最终落点的持久化。
it("单节点拖动复用数据和选择，重复坐标不触发更新", () => {
  const store = createProject()
  const before = store.getState()
  const move = { type: "position" as const, id: "n", dragging: true, position: { x: 8, y: 4 } }
  before.graph.onNodesChange([move])
  const during = store.getState()
  expect(during.nodes[0].data).toBe(before.nodes[0].data)
  expect(during.selectedNodeIds).toBe(before.selectedNodeIds)
  expect(during.revision).toBe(before.revision)
  before.graph.onNodesChange([move])
  expect(store.getState()).toBe(during)
  before.graph.onNodesChange([{ ...move, dragging: false }])
  expect(store.getState().revision).toBe(before.revision + 1)
  expect(delta(before.buffer.pending).nodes.upsert[0].position).toEqual(move.position)
})

it("只收集最终落点，同批新增再删除抵消，保留真实尺寸", () => {
  const store = createProject()
  const { graph, buffer } = store.getState()
  graph.onNodesChange([{ type: "position", id: "n", dragging: true, position: { x: 2, y: 0 } }])
  graph.onNodesChange([{ type: "dimensions", id: "n", dimensions: { width: 50, height: 60 } }])
  graph.insertGraph({ id: "tmp", data: {}, position: { x: 0, y: 0 } })
  graph.removeNode("tmp")
  expect(dirty(buffer.pending)).toBe(false)
  graph.onNodesChange([{ type: "position", id: "n", dragging: false, position: { x: 4, y: 0 } }])
  graph.onNodesChange([{ type: "dimensions", id: "n", resizing: false, setAttributes: true,
    dimensions: { width: 51, height: 60 } }])
  expect(delta(buffer.pending).nodes.upsert).toEqual([{ id: "n", data: {}, position: { x: 4, y: 0 }, width: 51, height: 60 }])
})

/// 模拟真实 IndexedDB 提交完成后才返回服务端版本。
function success(body: string) {
  return Response.json({ version: "v2", batchId: JSON.parse(body).batchId })
}

it("慢请求完成前保留下一批删除，使用新版本补存，冲突时停写", async () => {
  const store = createProject("slow")
  const sync = createCanvasSync(store)
  await sync.start()
  let finish!: () => void
  const patch = vi.fn().mockImplementationOnce((_, req) => new Promise<Response>(resolve => {
    finish = () => resolve(success(req.body))
  })).mockResolvedValue(new Response(null, { status: 409 }))
  vi.stubGlobal("fetch", patch)
  const { graph } = store.getState()
  graph.insertGraph({ id: "tmp", position: { x: 1, y: 2 }, data: {} })
  const saving = sync.flush()
  await vi.waitFor(() => expect(patch).toHaveBeenCalledTimes(1))
  expect((await sync.journal.read())?.inFlight?.batchId).toBe(JSON.parse(patch.mock.calls[0][1].body).batchId)
  graph.removeNode("tmp")
  finish()
  expect(await saving).toBe(false)
  expect(JSON.parse(patch.mock.calls[1][1].body)).toMatchObject({ baseVersion: "v2", nodes: { remove: ["tmp"] } })
  expect(store.getState().saveStatus).toBe("conflict")
  await sync.stop()
})

it("选择与面板不保存，持续编辑五秒触发上限，静默八百毫秒提交", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  const store = createProject("clock")
  const sync = createCanvasSync(store)
  await sync.start()
  const patch = vi.fn(async (_, req) => success(req.body))
  vi.stubGlobal("fetch", patch)
  const { graph, setUI } = store.getState()
  setUI({ agentOpen: false })
  graph.onNodesChange([{ type: "select", id: "n", selected: false }])
  await vi.advanceTimersByTimeAsync(900)
  expect(patch).not.toHaveBeenCalled()
  for (let i = 0; i < 10; i++) {
    graph.updateNodeData("n", { i })
    await vi.advanceTimersByTimeAsync(500)
  }
  await vi.waitFor(() => expect(patch).toHaveBeenCalledTimes(1))
  await sync.flush()
  graph.updateNodeData("n", { title: "第二批" })
  await vi.advanceTimersByTimeAsync(799)
  expect(patch).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1)
  await vi.waitFor(() => expect(patch).toHaveBeenCalledTimes(2))
  await sync.flush()
  await sync.stop()
})

it("确认失败只重试本地事务，未提交到本地时禁止发请求", async () => {
  const store = createProject("local")
  const sync = createCanvasSync(store)
  await sync.start()
  const patch = vi.fn(async (_, req) => success(req.body))
  vi.stubGlobal("fetch", patch)
  vi.spyOn(sync.journal, "write").mockRejectedValueOnce(new Error("quota"))
  vi.spyOn(sync.journal, "confirm").mockRejectedValueOnce(new Error("transaction"))
  store.getState().graph.updateNodeData("n", { title: "新稿" })
  expect(await sync.flush()).toBe(false)
  expect(patch).not.toHaveBeenCalled()
  expect(await sync.flush(true)).toBe(false)
  expect(await sync.flush(true)).toBe(true)
  expect(patch).toHaveBeenCalledTimes(1)
  expect(await sync.journal.read()).toBeUndefined()
  await sync.stop()
})

it("本地写入失败后继续编辑，落盘恢复后自动同步最新内容", async () => {
  const store = createProject("local-recovery")
  const sync = createCanvasSync(store)
  await sync.start()
  const patch = vi.fn(async (_, req) => success(req.body))
  vi.stubGlobal("fetch", patch)
  vi.spyOn(sync.journal, "write").mockRejectedValueOnce(new Error("写入失败"))
  store.getState().graph.updateNodeData("n", { title: "初稿" })
  await vi.waitFor(() => expect(store.getState().saveStatus).toBe("localError"))
  expect(patch).not.toHaveBeenCalled()

  // 仅靠下一次编辑恢复同步，不点击重试。
  store.getState().graph.updateNodeData("n", { title: "新稿" })
  await vi.waitFor(() => expect(store.getState().saveStatus).toBe("saved"), { timeout: 2500 })
  expect(patch).toHaveBeenCalledTimes(1)
  expect(JSON.parse(patch.mock.calls[0][1].body).nodes.upsert[0].data.title).toBe("新稿")
  await sync.stop()
})

it("网络恢复重发固定批次，后续修改单独提交", async () => {
  const store = createProject("offline")
  const sync = createCanvasSync(store)
  await sync.start()
  const patch = vi.fn(async (_, req) => success(req.body)).mockRejectedValueOnce(new Error("offline"))
  vi.stubGlobal("fetch", patch)
  store.getState().graph.updateNodeData("n", { title: "第一批" })
  expect(await sync.flush()).toBe(false)
  store.getState().graph.updateNodeData("n", { title: "第二批" })
  window.dispatchEvent(new Event("online"))
  window.dispatchEvent(new Event("online"))
  await sync.flush()
  expect(patch).toHaveBeenCalledTimes(3)
  expect(patch.mock.calls[0][1].body).toBe(patch.mock.calls[1][1].body)
  expect(JSON.parse(patch.mock.calls[2][1].body).nodes.upsert[0].data.title).toBe("第二批")
  await sync.stop()
})

it("发送前离开可继续同步，服务端已确认的批次不再重发", async () => {
  const first = createProject("resume")
  const sync = createCanvasSync(first)
  await sync.start()
  first.getState().graph.updateNodeData("n", { title: "待发送" })
  await sync.stop()

  const patch = vi.fn(async (_, req) => success(req.body))
  vi.stubGlobal("fetch", patch)
  const second = createProject("resume")
  const replay = createCanvasSync(second)
  vi.spyOn(replay.journal, "confirm").mockRejectedValueOnce(new Error("关闭前未确认"))
  await replay.start()
  expect(second.getState().nodes[0].data.title).toBe("待发送")
  await vi.waitFor(() => expect(second.getState().saveStatus).toBe("localError"))
  const batch = JSON.parse(patch.mock.calls[0][1].body)
  await replay.stop()

  const third = createProject("resume")
  third.setState({ version: "v2", lastBatchId: batch.batchId, nodes: batch.nodes.upsert })
  const recovered = createCanvasSync(third)
  await recovered.start()
  expect(await recovered.journal.read()).toBeUndefined()
  expect(patch).toHaveBeenCalledTimes(1)
  await recovered.stop()
})

it("无 online 事件时按 Retry-After 续传，不遗漏等待期间的新编辑", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  const store = createProject("backoff")
  const sync = createCanvasSync(store)
  await sync.start()
  const patch = vi.fn(async (_, req) => success(req.body))
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "3" } }))
  vi.stubGlobal("fetch", patch)
  store.getState().graph.updateNodeData("n", { title: "第一批" })
  await sync.flush()
  store.getState().graph.updateNodeData("n", { title: "第二批" })
  await vi.advanceTimersByTimeAsync(2999)
  expect(patch).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1)
  await vi.waitFor(() => expect(patch).toHaveBeenCalledTimes(3))
  await sync.flush()
  expect(await sync.journal.read()).toBeUndefined()
  await sync.stop()
})

it("同批新增删除抵消，不写网络，失焦提前保存后不重复提交", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  const store = createProject("cancel")
  const sync = createCanvasSync(store)
  await sync.start()
  const patch = vi.fn(async (_, req) => success(req.body))
  vi.stubGlobal("fetch", patch)
  const { graph } = store.getState()
  graph.insertGraph({ id: "new", position: { x: 0, y: 0 }, data: {} })
  await vi.advanceTimersByTimeAsync(250)
  graph.removeNode("new")
  await sync.flush()
  expect(patch).not.toHaveBeenCalled()
  graph.updateNodeData("n", { title: "失焦" })
  await sync.flush()
  await vi.advanceTimersByTimeAsync(6000)
  expect(patch).toHaveBeenCalledTimes(1)
  await sync.stop()
})

it("远端移动后重放本地改词，保留选择并换用新批次号", async () => {
  const store = createProject("replay")
  const sync = createCanvasSync(store)
  await sync.start()
  const graph = { nodes: [{ id: "n", position: { x: 5, y: 9 }, data: {} }], edges: [] }
  const patch = vi.fn().mockResolvedValueOnce(Response.json({ graph, version: "v2" }, { status: 409 }))
    .mockImplementationOnce((_, req) => Response.json({ batchId: JSON.parse(req.body).batchId, version: "v3" }))
  vi.stubGlobal("fetch", patch)
  store.getState().graph.updateNodeData("n", { prompt: "近景" })
  expect(await sync.flush()).toBe(true)
  const [first, second] = patch.mock.calls.map(call => JSON.parse(call[1].body))
  expect(first.batchId).not.toBe(second.batchId)
  expect(second).toMatchObject({ baseVersion: "v2", nodes: { upsert: [{ position: { x: 5, y: 9 }, data: { prompt: "近景" } }] } })
  expect(store.getState()).toMatchObject({ version: "v3", selectedNodeIds: ["n"] })
  await sync.stop()
})

it("历史回执使用最新图，只补交在途期间的标题", async () => {
  const store = createProject("receipt")
  const sync = createCanvasSync(store)
  await sync.start()
  const graph = { nodes: [{ id: "n", position: { x: 5, y: 9 }, data: { prompt: "近景" } }], edges: [] }
  const patch = vi.fn().mockImplementationOnce((_, req) => {
    store.getState().graph.updateNodeData("n", { title: "镜头" })
    return Response.json({ batchId: JSON.parse(req.body).batchId, version: "v2", latestVersion: "v3", graph })
  }).mockImplementationOnce((_, req) => Response.json({ batchId: JSON.parse(req.body).batchId, version: "v4" }))
  vi.stubGlobal("fetch", patch)
  store.getState().graph.updateNodeData("n", { prompt: "近景" })
  expect(await sync.flush()).toBe(true)
  expect(JSON.parse(patch.mock.calls[1][1].body)).toMatchObject({
    baseVersion: "v3", nodes: { upsert: [{ position: { x: 5, y: 9 }, data: { title: "镜头", prompt: "近景" } }] },
  })
  expect(store.getState().version).toBe("v4")
  await sync.stop()
})

it("外部变更触发补查，保留选区且不回传 PATCH", async () => {
  const events = Object.assign(new EventTarget(), { close: vi.fn() })
  vi.stubGlobal("EventSource", vi.fn(function () { return events }))
  const store = createProject("external")
  const sync = createCanvasSync(store)
  const graph = { nodes: [{ id: "n", position: { x: 9, y: 0 }, data: {} }], edges: [] }
  const fetchGraph = vi.fn().mockResolvedValue(Response.json({ version: "v3", graph }))
  vi.stubGlobal("fetch", fetchGraph)
  await sync.start()
  events.dispatchEvent(new Event("canvas.changed"))
  await vi.waitFor(() => expect(store.getState().version).toBe("v3"))
  expect(store.getState().selectedNodeIds).toEqual(["n"])
  expect(store.getState().revision).toBe(0)
  expect(await sync.flush()).toBe(true)
  expect(fetchGraph).toHaveBeenCalledTimes(1)
  await sync.stop()
})
