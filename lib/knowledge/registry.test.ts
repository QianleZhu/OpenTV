import { describe, expect, it } from "vitest"
import { BUILTIN_DOCS, duplicateSlugs } from "./registry"
import { KNOWLEDGE_CATEGORIES } from "./categories"

const VALID_CATEGORIES = new Set(KNOWLEDGE_CATEGORIES.map((c) => c.value))

describe("内置资料清单", () => {
  it("slug 不能重复 —— 撞车时 upsert 会互相覆盖,症状是「改了 A 结果 B 变了」", () => {
    expect(duplicateSlugs()).toEqual([])
  })

  it("category 必须是合法分类", () => {
    // 技巧库那边就栽在这:seed-skills 里写了 category:"video",而合法值里根本没有它,
    // 种进去会全部落到「通用」,在按步骤过滤的选择器里一条都看不见
    const bad = BUILTIN_DOCS.filter((d) => !VALID_CATEGORIES.has(d.category))
    expect(bad.map((d) => `${d.slug}: ${d.category}`)).toEqual([])
  })

  it("每篇都有标题、摘要、正文,正文不能是占位", () => {
    for (const d of BUILTIN_DOCS) {
      expect(d.title.trim(), d.slug).not.toBe("")
      expect(d.summary.trim(), d.slug).not.toBe("")
      expect(d.body.trim().length, d.slug).toBeGreaterThan(200)
    }
  })

  it("slug 用小写短横线,不带空格 —— 它要进 URL", () => {
    for (const d of BUILTIN_DOCS) {
      expect(d.slug, d.slug).toMatch(/^[a-z0-9-]+$/)
    }
  })

  it("正文里不能出现三反引号代码块", () => {
    // 这些常量是模板字符串,反引号要转义;转义过的 Markdown 极易在下次编辑时被改坏。
    // 资料是手艺散文不是代码,用缩进块或「」引号即可
    for (const d of BUILTIN_DOCS) {
      expect(d.body.includes("```"), `${d.slug} 正文里有代码块`).toBe(false)
    }
  })

  it("标签非空且不重复(标签是搜索入口,空标签等于占位)", () => {
    for (const d of BUILTIN_DOCS) {
      expect(d.tags.length, d.slug).toBeGreaterThan(0)
      expect(new Set(d.tags).size, d.slug).toBe(d.tags.length)
    }
  })
})
