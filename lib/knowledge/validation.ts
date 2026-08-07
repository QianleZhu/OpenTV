// 资料的入参校验。正文可以很长(内置资料就有上千字),但不能没有边界 ——
// 不设上限的话一次误粘贴就能塞进一整本书。

import { KNOWLEDGE_CATEGORIES } from "./categories"
import type { KnowledgeDocInput } from "./store-types"

const VALID = new Set<string>(KNOWLEDGE_CATEGORIES.map((c) => c.value))

const MAX_TITLE = 120
const MAX_SUMMARY = 300
const MAX_BODY = 100_000
const MAX_TAGS = 8
const MAX_TAG_LEN = 20

export type ParseResult =
  | { ok: true; value: KnowledgeDocInput }
  | { ok: false; error: string }

export function parseDocInput(raw: unknown): ParseResult {
  if (!raw || typeof raw !== "object") return { ok: false, error: "请求体不合法" }
  const b = raw as Record<string, unknown>

  const title = typeof b.title === "string" ? b.title.trim() : ""
  if (!title) return { ok: false, error: "请填写标题" }
  if (title.length > MAX_TITLE) return { ok: false, error: `标题不能超过 ${MAX_TITLE} 字` }

  const summary = typeof b.summary === "string" ? b.summary.trim() : ""
  if (summary.length > MAX_SUMMARY) return { ok: false, error: `摘要不能超过 ${MAX_SUMMARY} 字` }

  const body = typeof b.body === "string" ? b.body.trim() : ""
  if (!body) return { ok: false, error: "请填写正文" }
  if (body.length > MAX_BODY) return { ok: false, error: "正文太长了" }

  const category = typeof b.category === "string" ? b.category : "general"
  if (!VALID.has(category)) return { ok: false, error: "分类不合法" }

  // 标签:去空、去重、限长限量。空标签是搜索里的噪音,重复标签是展示上的噪音
  const rawTags = Array.isArray(b.tags) ? b.tags : []
  const tags = [
    ...new Set(
      rawTags
        .filter((t): t is string => typeof t === "string")
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  ].slice(0, MAX_TAGS)
  if (tags.some((t) => t.length > MAX_TAG_LEN)) {
    return { ok: false, error: `单个标签不能超过 ${MAX_TAG_LEN} 字` }
  }

  return { ok: true, value: { title, summary, category, tags, body } }
}
