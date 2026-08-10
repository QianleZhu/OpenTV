import { describe, expect, it } from "vitest"
import { shouldAdoptExternalContent } from "./text-node"

// 真实事故:侧边 Agent 调 update_node 写文本节点,**标题变了、正文没变**。
// 原因是 useEditor 的 content 只在初始化时读一次,之后 data.content 再变编辑器也不知道。
// 标题是直接渲染 d.title,所以看起来「一半生效」,更容易被当成模型没写。

describe("外部正文该不该灌进编辑器", () => {
  it("外部改了且没在编辑 → 灌(这就是 Agent 写入的场景)", () => {
    expect(shouldAdoptExternalContent("<p>新剧本</p>", "<p></p>", false)).toBe(true)
  })

  it("正在编辑 → 不灌,否则打断打字", () => {
    // 用户敲字 → onUpdate 写库 → data 变 → 这个 effect 触发。此时灌回去会重设文档
    expect(shouldAdoptExternalContent("<p>用户刚敲的</p>", "<p>用户刚敲</p>", true)).toBe(false)
  })

  it("内容一致 → 不灌,否则光标被踢到末尾", () => {
    expect(shouldAdoptExternalContent("<p>一样</p>", "<p>一样</p>", false)).toBe(false)
  })

  it("外部清空 → 也要灌(删除是合法的写入)", () => {
    expect(shouldAdoptExternalContent("", "<p>旧内容</p>", false)).toBe(true)
  })

  it("空 → 空 不重复设置", () => {
    expect(shouldAdoptExternalContent("", "", false)).toBe(false)
  })
})
