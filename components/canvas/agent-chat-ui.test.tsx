// @vitest-environment jsdom

import { StrictMode } from "react"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { ModelMenu, useStickToBottom } from "./agent-chat-ui"

// 严格模式会在同一对元素上依次挂载、清理和重新挂载监听。
function Messages() {
  const { scrollerRef, contentRef, scrollToBottom, detached } = useStickToBottom<HTMLDivElement, HTMLDivElement>()
  return <div ref={scrollerRef} data-testid="scroll">
    <div ref={contentRef} />
    {detached && <button onClick={scrollToBottom}>回到最新消息</button>}
  </div>
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("流式增高时跟随，手动上滑暂停，回到底部后继续", () => {
  const observers = new Set<() => void>()
  vi.stubGlobal("ResizeObserver", class {
    constructor(private resize: () => void) {}
    observe() { observers.add(this.resize) }
    disconnect() { observers.delete(this.resize) }
  })
  render(<StrictMode><Messages /></StrictMode>)
  const el = screen.getByTestId("scroll")
  let height = 800
  Object.defineProperties(el, { scrollHeight: { get: () => height }, clientHeight: { value: 300 } })
  // 模拟浏览器把 scrollTop 截断到可滚动范围。
  let top = 0
  Object.defineProperty(el, "scrollTop", { get: () => top, set: value => { top = Math.min(value, height - 300) } })
  act(() => observers.forEach(resize => resize()))
  expect(top).toBe(500)
  fireEvent.scroll(el)
  el.scrollTop = 200
  fireEvent.scroll(el)
  height += 240
  act(() => observers.forEach(resize => resize()))
  expect(top).toBe(200)
  fireEvent.click(screen.getByText("回到最新消息"))
  expect(top).toBe(740)
  height += 120
  act(() => observers.forEach(resize => resize()))
  expect(top).toBe(860)
})

it("模型菜单支持点外与键盘关闭", () => {
  render(<ModelMenu value="test" onChange={vi.fn()} thinking={false} onThinkingChange={vi.fn()} />)
  const trigger = screen.getByLabelText("选择模型")
  fireEvent.click(trigger)
  expect(screen.getByRole("listbox")).toBeVisible()
  fireEvent.pointerDown(document.body)
  expect(trigger).toHaveAttribute("aria-expanded", "false")
  fireEvent.click(trigger)
  fireEvent.keyDown(document, { key: "Escape" })
  expect(trigger).toHaveAttribute("aria-expanded", "false")
})
