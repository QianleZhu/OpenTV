// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { renderHighlighted } from "./highlight-area"

afterEach(cleanup)

/// 渲染后取出所有被标成高亮的文本片段
function highlighted(text: string, names: string[]): string[] {
  const { container } = render(<div>{renderHighlighted(text, names)}</div>)
  return Array.from(container.querySelectorAll("span.text-vermilion")).map((el) => el.textContent ?? "")
}

describe("提示词高亮", () => {
  it("只高亮带 @ 的引用——裸名字不高亮(否则等于骗用户说它引用上了)", () => {
    expect(highlighted("模特主体=@模特", ["模特"])).toEqual(["@模特"])
    expect(highlighted("模特走进房间", ["模特"])).toEqual([])
  })

  it("多个引用各自高亮,@ 一起进高亮区", () => {
    expect(highlighted("@模特 站在 @场景 里", ["模特", "场景"])).toEqual(["@模特", "@场景"])
  })

  it("解析后的位置引用也高亮:@imageN / @videoN / @audioN", () => {
    expect(highlighted("@image1 与 @video2,BGM 用 @audio1", [])).toEqual([
      "@image1",
      "@video2",
      "@audio1",
    ])
  })

  it("历史的中文形式仍然高亮 —— 老提示词里还留着", () => {
    expect(highlighted("@图片1 与 @视频2,BGM 用 @音频1", [])).toEqual([
      "@图片1",
      "@视频2",
      "@音频1",
    ])
  })

  it("名字互为前缀时长名优先,不会把 @模特二 拆成 @模特 + 二", () => {
    expect(highlighted("@模特二 出场", ["模特", "模特二"])).toEqual(["@模特二"])
  })

  it("名字含正则元字符也不炸(节点标题可能带括号/点)", () => {
    expect(highlighted("参考 @example.mp4(原声)", ["example.mp4(原声)"])).toEqual(["@example.mp4(原声)"])
  })

  it("没有名字表时仍能高亮位置引用,且不误伤普通文本", () => {
    expect(highlighted("普通一句话,没有引用", [])).toEqual([])
  })
})
