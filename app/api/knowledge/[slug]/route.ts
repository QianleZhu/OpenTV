// 取一篇资料的全文。列表接口不带正文,读的时候才拉 —— 内置资料加起来几万字,
// 一次全塞进列表响应没必要。

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { auth } from "@/lib/auth"
import { jsonError } from "@/lib/http"
import { resolveActiveOrganization } from "@/lib/active-org"
import { getKnowledgeDoc } from "@/lib/knowledge/store"

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } }

export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return jsonError("未登录", 401)
  const organizationId = await resolveActiveOrganization(
    { userId: session.user.id, activeOrganizationId: session.session.activeOrganizationId },
    prisma,
  )
  if (!organizationId) return jsonError("没有可用的工作区", 403)

  const { slug } = await params
  const doc = await getKnowledgeDoc(slug, organizationId)
  if (!doc) return jsonError("资料不存在", 404)
  return NextResponse.json({ doc }, NO_STORE)
}
