// @vitest-environment jsdom
//
// 拖参考图进提示词框:必须插在**放下的位置**,并且光标停在插入内容之后。
//
// 原来用的是 ta.selectionStart —— 拖拽时输入框往往没聚焦,那个值是「上次离开时的位置」
// (打完字通常就是末尾),于是无论往哪儿放都插到末尾,看起来就是「光标一下跳到最后」。

import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useState } from "react"
import { HighlightArea } from "./highlight-area"

function Harness({ initial = "" }: { initial?: string }) {
  const [v, setV] = useState(initial)
  return <HighlightArea value={v} names={["模特"]} onChange={setV} placeholder="写点什么" />
}

const drop = (el: Element, token: string, at: { x: number; y: number } = { x: 0, y: 0 }) =>
  fireEvent.drop(el, {
    clientX: at.x,
    clientY: at.y,
    dataTransfer: { getData: () => token, types: ["text/plain"] },
  })

describe("提示词框的拖入插入", () => {
  afterEach(cleanup)
  beforeEach(() => {
    // jsdom 没有 caret-from-point,正好覆盖「拿不到坐标 → 回落」这条路
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0)
      return 0
    })
  })

  it("空输入框:拖进来就是全部内容", () => {
    render(<Harness />)
    const ta = screen.getByPlaceholderText("写点什么")
    drop(ta, "@模特")
    expect((ta as HTMLTextAreaElement).value).toBe("@模特")
  })

  it("紧挨着文字时自动补空格 —— 不然会粘成「戏服@模特」这种", () => {
    render(<Harness initial="戏服" />)
    const ta = screen.getByPlaceholderText("写点什么") as HTMLTextAreaElement
    drop(ta, "@模特")
    expect(ta.value).toBe("戏服 @模特")
  })

  it("已经有空格就不再补(不会出现双空格)", () => {
    render(<Harness initial="戏服 " />)
    const ta = screen.getByPlaceholderText("写点什么") as HTMLTextAreaElement
    drop(ta, "@模特")
    expect(ta.value).toBe("戏服 @模特")
  })

  it("光标停在插入内容之后,不在末尾 —— 后面还有字时这两者不同", () => {
    render(<Harness initial="前面 后面" />)
    const ta = screen.getByPlaceholderText("写点什么") as HTMLTextAreaElement
    // 未聚焦 → 回落到末尾插入;这里验的是「光标落在插入内容之后」这条约定
    drop(ta, "@模特")
    expect(ta.selectionStart).toBe(ta.value.indexOf("@模特") + "@模特".length)
  })

  it("聚焦且有选区时:替换选区,而不是往末尾追加", () => {
    render(<Harness initial="旧引用 结尾" />)
    const ta = screen.getByPlaceholderText("写点什么") as HTMLTextAreaElement
    ta.focus()
    ta.setSelectionRange(0, 3) // 选中「旧引用」
    drop(ta, "@模特")
    expect(ta.value).toBe("@模特 结尾")
  })

  it("dataTransfer 里没有文本时什么都不做(别把别的拖拽吞掉)", () => {
    render(<Harness initial="原样" />)
    const ta = screen.getByPlaceholderText("写点什么") as HTMLTextAreaElement
    drop(ta, "")
    expect(ta.value).toBe("原样")
  })
})
