// @vitest-environment jsdom
//
// 「回车发送」必须挡住输入法组词中的回车。中文输入法用回车**确认候选词**,
// 而 keydown 比 compositionend 先到 —— 不挡的话「选词」会被当成「发送」,
// 打一半的话就飞出去了。
//
// 这里不渲染整个面板(它要 useChat / ReactFlow / 一堆 provider,成本高且脆),
// 而是把那段判断抽成同一个形状直接测:守卫必须是 handler 的**第一句**,
// 而不是塞在某个分支里 —— 后者会漏掉别的回车行为(比如「/」技巧菜单的选中)。

import { describe, expect, it, vi } from "vitest"

/// 和 canvas-agent-panel / workflow-agent-panel 里那段 onKeyDown 同形
function makeHandler(opts: { onSend: () => void; onPickSkill?: () => void; menuOpen?: boolean }) {
  return (e: {
    key: string
    shiftKey?: boolean
    nativeEvent: { isComposing: boolean }
    preventDefault: () => void
  }) => {
    if (e.nativeEvent.isComposing) return
    if (opts.menuOpen && e.key === "Enter") {
      e.preventDefault()
      opts.onPickSkill?.()
      return
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      opts.onSend()
    }
  }
}

const key = (k: string, composing: boolean, shift = false) => ({
  key: k,
  shiftKey: shift,
  nativeEvent: { isComposing: composing },
  preventDefault: vi.fn(),
})

describe("回车发送 vs 输入法组词", () => {
  it("组词中按回车 = 确认候选词,不能发送", () => {
    const onSend = vi.fn()
    makeHandler({ onSend })(key("Enter", true))
    expect(onSend).not.toHaveBeenCalled()
  })

  it("没在组词时按回车才发送", () => {
    const onSend = vi.fn()
    makeHandler({ onSend })(key("Enter", false))
    expect(onSend).toHaveBeenCalledOnce()
  })

  it("Shift+Enter 换行,不发送", () => {
    const onSend = vi.fn()
    makeHandler({ onSend })(key("Enter", false, true))
    expect(onSend).not.toHaveBeenCalled()
  })

  it("守卫要在最前面:组词中的回车连「/」技巧菜单的选中也不该触发", () => {
    // 这条是重点。守卫如果只写在发送那个分支里,菜单打开时的回车照样会误触发
    const onSend = vi.fn()
    const onPickSkill = vi.fn()
    makeHandler({ onSend, onPickSkill, menuOpen: true })(key("Enter", true))
    expect(onPickSkill).not.toHaveBeenCalled()
    expect(onSend).not.toHaveBeenCalled()
  })

  it("菜单打开且没在组词:回车选技巧,不发送", () => {
    const onSend = vi.fn()
    const onPickSkill = vi.fn()
    makeHandler({ onSend, onPickSkill, menuOpen: true })(key("Enter", false))
    expect(onPickSkill).toHaveBeenCalledOnce()
    expect(onSend).not.toHaveBeenCalled()
  })

  it("组词中的其它键不受影响", () => {
    const onSend = vi.fn()
    const h = makeHandler({ onSend })
    for (const k of ["a", "Escape", "ArrowUp"]) h(key(k, true))
    expect(onSend).not.toHaveBeenCalled()
  })
})
