import { describe, expect, it } from "vitest"
import type { SchemaFieldRow } from "@/lib/workflow/node-spec"
import { selectDataAtPath, selectSchemaAtPath } from "./select"

// 小说 schema:title/genre + chapters(对象数组)
const novelSchema: SchemaFieldRow[] = [
  { key: "title", type: "string", description: "书名" },
  { key: "genre", type: "string", description: "题材" },
  {
    key: "chapters",
    type: "array",
    description: "章节",
    items: {
      key: "",
      type: "object",
      description: "",
      fields: [
        { key: "title", type: "string", description: "章节名" },
        { key: "summary", type: "string", description: "梗概" },
      ],
    },
  },
]

const novelData = {
  title: "赤壁夜火",
  genre: "历史",
  chapters: [
    { title: "江风夜巡", summary: "乌林水寨起风" },
    { title: "火起", summary: "火船顺风而下" },
  ],
}

describe("selectSchemaAtPath", () => {
  it("returns the top-level fields for the whole document", () => {
    expect(selectSchemaAtPath(novelSchema, "", false).map((f) => f.key)).toEqual([
      "title",
      "genre",
      "chapters",
    ])
  })

  it("returns the element fields when iterating an object array", () => {
    expect(selectSchemaAtPath(novelSchema, "chapters", true).map((f) => f.key)).toEqual([
      "title",
      "summary",
    ])
  })

  it("returns [] for an invalid path", () => {
    expect(selectSchemaAtPath(novelSchema, "nope", false)).toEqual([])
  })

  it("returns [] for a non-iterated array (structure opaque)", () => {
    expect(selectSchemaAtPath(novelSchema, "chapters", false)).toEqual([])
  })
})

describe("selectDataAtPath", () => {
  it("returns the whole document for an empty path", () => {
    expect(selectDataAtPath(novelData, "")).toEqual(novelData)
  })

  it("selects an array element by index when iterating", () => {
    expect(selectDataAtPath(novelData, "chapters", 1)).toEqual({
      title: "火起",
      summary: "火船顺风而下",
    })
  })

  it("walks a nested path", () => {
    expect(selectDataAtPath(novelData, "chapters.0.summary")).toBe("乌林水寨起风")
  })

  it("returns undefined for a missing path", () => {
    expect(selectDataAtPath(novelData, "author.name")).toBeUndefined()
  })
})
