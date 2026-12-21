import { describe, expect, it } from "vitest"
import { EditConflict, mergeFields } from "./merge-fields"

describe("三方字段合并", () => {
  const base = { position: { x: 1, y: 1 }, prompt: "旧", refs: ["a", "b"], model: "a", duration: 5 }
  it("移动、改词和相同修改可同时保留", () => {
    const local = { ...base, position: { x: 2, y: 1 } }
    const remote = { ...base, prompt: "新" }
    expect(mergeFields("1", base, local, remote)).toEqual({ ...local, prompt: "新" })
    expect(mergeFields("1", base, remote, remote)).toEqual(remote)
  })
  it.each([
    [{ position: { x: 2, y: 1 } }, { position: { x: 1, y: 2 } }],
    [{ refs: ["b", "a"] }, { refs: ["a"] }],
    [{ model: "b" }, { duration: 8 }],
  ])("拒绝拼接冲突值 %o", (left, right) => {
    expect(() => mergeFields("1", base, { ...base, ...left }, { ...base, ...right },
      [["model", "duration"]])).toThrow(EditConflict)
  })
})
