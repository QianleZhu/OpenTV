// 资料库:列表 + 新建。
// 内置资料随出厂种进每个工作区(幂等),用户可以在此基础上加自己的。

import { NextRequest, NextResponse } from "next/server"
import { jsonError } from "@/lib/http"
import { createKnowledgeDoc, listKnowledgeDocs } from "@/lib/knowledge/store"
import { parseDocInput } from "@/lib/knowledge/validation"
import { requireKnowledgeAccess } from "@/lib/knowledge/route-guard"

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } }

export async function GET(request: NextRequest) {
  const g = await requireKnowledgeAccess(request)
  if (!g.ok) return g.response
  const docs = await listKnowledgeDocs(g.organizationId, g.userId)
  return NextResponse.json({ docs }, NO_STORE)
}

export async function POST(request: NextRequest) {
  const g = await requireKnowledgeAccess(request)
  if (!g.ok) return g.response

  const parsed = parseDocInput(await request.json().catch(() => null))
  if (!parsed.ok) return jsonError(parsed.error, 422)

  const doc = await createKnowledgeDoc(g.organizationId, g.userId, parsed.value)
  return NextResponse.json({ doc }, NO_STORE)
}
