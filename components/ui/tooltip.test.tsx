// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { Tooltip } from "./tooltip"

describe("Tooltip", () => {
  afterEach(cleanup)

  it("悬停立刻出现,移开就消失(不等原生 title 那一两秒)", async () => {
    render(
      <Tooltip content="需要参考图">
        <button>生成</button>
      </Tooltip>,
    )
    expect(screen.queryByRole("tooltip")).toBeNull()

    // 事件挂在外层 span 上,所以从按钮的父节点触发
    const wrapper = screen.getByText("生成").parentElement!
    fireEvent.mouseEnter(wrapper)
    expect(screen.getByRole("tooltip")).toHaveTextContent("需要参考图")

    // 出现必须是**同步**的(上面那句已经断言了),消失可以等退场动画走完 ——
    // 用户等不了的是「出现」,不是「消失」
    fireEvent.mouseLeave(wrapper)
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull())
  })

  it("**disabled 的按钮也能弹** —— 这是它存在的理由", () => {
    // 浏览器不给 disabled 表单控件派发 mouse 事件,所以悬停区必须在外层 span。
    // 挂在按钮上写的话这条会失败,而那正是原生 title 在灰按钮上时有时无的原因
    render(
      <Tooltip content="这个模型需要参考图">
        <button disabled>生成</button>
      </Tooltip>,
    )
    const wrapper = screen.getByText("生成").parentElement!
    fireEvent.mouseEnter(wrapper)
    expect(screen.getByRole("tooltip")).toHaveTextContent("这个模型需要参考图")
  })

  it("content 为空时不弹(调用方不必自己写条件包裹)", () => {
    render(
      <Tooltip content="">
        <button>生成</button>
      </Tooltip>,
    )
    fireEvent.mouseEnter(screen.getByText("生成").parentElement!)
    expect(screen.queryByRole("tooltip")).toBeNull()
  })
})
