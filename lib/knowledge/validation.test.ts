import { describe, expect, it } from "vitest"
import { parseDocInput } from "./validation"

const ok = { title: "标题", summary: "摘要", category: "camera", tags: ["a"], body: "正文" }

describe("资料入参校验", () => {
  it("正常输入通过,并把两头空白去掉", () => {
    const r = parseDocInput({ ...ok, title: "  标题  ", body: "  正文  " })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.title).toBe("标题")
      expect(r.value.body).toBe("正文")
    }
  })

  it("标题和正文是必填 —— 空的存进去就是一张看不懂的卡片", () => {
    expect(parseDocInput({ ...ok, title: "   " }).ok).toBe(false)
    expect(parseDocInput({ ...ok, body: "" }).ok).toBe(false)
  })

  it("分类必须合法,不合法直接拒绝而不是默默落到通用", () => {
    expect(parseDocInput({ ...ok, category: "video" }).ok).toBe(false)
    expect(parseDocInput({ ...ok, category: "camera" }).ok).toBe(true)
  })

  it("缺 category 时回落到 general(旧客户端不传也不该报错)", () => {
    const r = parseDocInput({ title: "t", body: "b" })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.category).toBe("general")
  })

  it("标签去空、去重、限量 8 个", () => {
    const r = parseDocInput({
      ...ok,
      tags: [" 光 ", "光", "", "   ", "a", "b", "c", "d", "e", "f", "g", "h"],
    })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.tags).not.toContain("")
      expect(new Set(r.value.tags).size).toBe(r.value.tags.length)
      expect(r.value.tags.length).toBeLessThanOrEqual(8)
    }
  })

  it("非字符串的标签直接丢掉,不要在下游炸开", () => {
    const r = parseDocInput({ ...ok, tags: ["好的", 123, null, { x: 1 }] })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.tags).toEqual(["好的"])
  })

  it("超长的标题/摘要/标签/正文都要拦", () => {
    expect(parseDocInput({ ...ok, title: "x".repeat(121) }).ok).toBe(false)
    expect(parseDocInput({ ...ok, summary: "x".repeat(301) }).ok).toBe(false)
    expect(parseDocInput({ ...ok, tags: ["x".repeat(21)] }).ok).toBe(false)
    expect(parseDocInput({ ...ok, body: "x".repeat(100_001) }).ok).toBe(false)
  })

  it("请求体不是对象时给出明确错误,不要抛异常", () => {
    expect(parseDocInput(null).ok).toBe(false)
    expect(parseDocInput("字符串").ok).toBe(false)
    expect(parseDocInput(undefined).ok).toBe(false)
  })
})
