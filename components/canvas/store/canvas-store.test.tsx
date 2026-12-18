// @vitest-environment jsdom
import React, { Profiler } from "react"
import { act, cleanup, render } from "@testing-library/react"
import { ReactFlowProvider } from "@xyflow/react"
import { afterEach, expect, it, vi } from "vitest"
import { CanvasContext, useCanvasStore } from "../canvas-context"
import { createCanvasStore } from "./canvas-store"
import { useCanvasSave } from "./use-canvas-save"

/// 两个项目使用相同节点 ID，验证图操作不会跨实例传播。
function createProject(projectId = "a") {
  return createCanvasStore({
    projectId, projectName: projectId, graphVersion: "v1",
    initialGraph: { nodes: [{ id: "n", position: { x: 0, y: 0 }, data: {}, selected: true }], edges: [] },
  })
}

/// 模拟只读取选择结果的面板，使用真实订阅与保存逻辑。
function Selection() {
  useCanvasSave()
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

it("面板变化不保存，慢请求完成后使用新版本补存，冲突时停写", async () => {
  vi.useFakeTimers()
  const store = createProject()
  let finish!: (response: Response) => void
  const put = vi.fn().mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve }))
    .mockResolvedValue(new Response(null, { status: 409 }))
  vi.stubGlobal("fetch", put)
  mount(store)
  const { graph, setUI } = store.getState()
  setUI({ agentOpen: false })
  await vi.advanceTimersByTimeAsync(900)
  expect(put).not.toHaveBeenCalled()
  graph.updateNodeData("n", { title: "初稿" })
  await vi.advanceTimersByTimeAsync(800)
  graph.updateNodeData("n", { title: "新稿" })
  await vi.advanceTimersByTimeAsync(800)
  expect(put).toHaveBeenCalledTimes(1)
  finish(Response.json({ version: "v2" }))
  await vi.advanceTimersByTimeAsync(0)
  expect(JSON.parse(put.mock.calls[1][1].body)).toMatchObject({
    baseVersion: "v2", graph: { nodes: [{ data: { title: "新稿" } }] },
  })
  expect(store.getState().saveStatus).toBe("conflict")
  graph.removeNode("n")
  await vi.advanceTimersByTimeAsync(900)
  expect(put).toHaveBeenCalledTimes(2)
})
