// 单篇资料:读全文 / 改 / 删 / 恢复默认。
//
// 列表接口不带正文(内置资料加起来几万字),读的时候才拉。

import { NextRequest, NextResponse } from "next/server"
import { jsonError } from "@/lib/http"
import {
  deleteKnowledgeDoc,
  getKnowledgeDoc,
  restoreKnowledgeDoc,
  updateKnowledgeDoc,
} from "@/lib/knowledge/store"
import { parseDocInput } from "@/lib/knowledge/validation"
import { requireKnowledgeAccess } from "@/lib/knowledge/route-guard"

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } }
type Ctx = { params: Promise<{ slug: string }> }

export async function GET(request: NextRequest, { params }: Ctx) {
  const g = await requireKnowledgeAccess(request)
  if (!g.ok) return g.response
  const { slug } = await params
  const doc = await getKnowledgeDoc(slug, g.organizationId)
  if (!doc) return jsonError("资料不存在", 404)
  return NextResponse.json({ doc }, NO_STORE)
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const g = await requireKnowledgeAccess(request)
  if (!g.ok) return g.response
  const { slug } = await params

  // ?restore=1 → 把内置资料改回出厂版本(用户自建的没有出厂版本,会 404)
  if (new URL(request.url).searchParams.get("restore") === "1") {
    const doc = await restoreKnowledgeDoc(slug, g.organizationId)
    if (!doc) return jsonError("这篇没有可恢复的出厂版本", 404)
    return NextResponse.json({ doc }, NO_STORE)
  }

  const parsed = parseDocInput(await request.json().catch(() => null))
  if (!parsed.ok) return jsonError(parsed.error, 422)

  const doc = await updateKnowledgeDoc(slug, g.organizationId, parsed.value)
  if (!doc) return jsonError("资料不存在", 404)
  return NextResponse.json({ doc }, NO_STORE)
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const g = await requireKnowledgeAccess(request)
  if (!g.ok) return g.response
  const { slug } = await params
  const done = await deleteKnowledgeDoc(slug, g.organizationId)
  if (!done) return jsonError("资料不存在", 404)
  return NextResponse.json({ ok: true }, NO_STORE)
}
