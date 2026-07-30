import { describe, expect, it } from "vitest"
import {
  createProjectSchema,
  defaultProjectName,
  isProjectKind,
  PROJECT_KINDS,
} from "./index"
import { formatRelativeTime } from "@/lib/utils"

describe("createProjectSchema", () => {
  it("defaults to the canvas kind", () => {
    expect(createProjectSchema.parse({}).kind).toBe("canvas")
  })

  it("accepts the workflow kind", () => {
    expect(createProjectSchema.parse({ kind: "workflow" }).kind).toBe("workflow")
  })

  it("rejects an unknown kind", () => {
    expect(() => createProjectSchema.parse({ kind: "dag" })).toThrow()
  })

  it("ignores name/topic if a caller still sends them (新建不再问这些)", () => {
    const parsed = createProjectSchema.parse({ name: "旧字段", topic: "旧简介" })
    expect(parsed).toEqual({ kind: "canvas" })
  })
})

describe("defaultProjectName", () => {
  it("names each kind", () => {
    expect(defaultProjectName("canvas")).toBe("未命名的画布")
    expect(defaultProjectName("workflow")).toBe("未命名的工作流")
  })

  it("covers every kind (加了新形态就会在这里失败)", () => {
    for (const kind of PROJECT_KINDS) {
      expect(defaultProjectName(kind)).toMatch(/^未命名的/)
    }
  })
})

describe("isProjectKind", () => {
  it.each([["canvas", true], ["workflow", true], ["dag", false], [undefined, false], [1, false]])(
    "%s → %s",
    (value, expected) => {
      expect(isProjectKind(value)).toBe(expected)
    },
  )
})

describe("formatRelativeTime", () => {
  const now = new Date("2026-07-11T12:00:00")

  it.each([
    [new Date("2026-07-11T11:59:40"), "刚刚"],
    [new Date("2026-07-11T11:30:00"), "30 分钟前"],
    [new Date("2026-07-11T09:00:00"), "3 小时前"],
    [new Date("2026-07-09T12:00:00"), "2 天前"],
    [new Date("2026-06-25T12:00:00"), "2 周前"],
    [new Date("2026-01-01T12:00:00"), "2026-01-01"],
  ])("formats %s as %s", (date, expected) => {
    expect(formatRelativeTime(date, now)).toBe(expected)
  })
})
