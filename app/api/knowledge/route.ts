// 资料库列表。任何登录用户都能读:资料是给人看的手艺内容,不是敏感资源。
// 平台内置的对所有工作区可见,工作区自己写的只有自己人能看到。

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { auth } from "@/lib/auth"
import { jsonError } from "@/lib/http"
import { resolveActiveOrganization } from "@/lib/active-org"
import { listKnowledgeDocs } from "@/lib/knowledge/store"

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } }

export async function GET(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return jsonError("未登录", 401)
  const organizationId = await resolveActiveOrganization(
    { userId: session.user.id, activeOrganizationId: session.session.activeOrganizationId },
    prisma,
  )
  if (!organizationId) return jsonError("没有可用的工作区", 403)

  const docs = await listKnowledgeDocs(organizationId)
  return NextResponse.json({ docs }, NO_STORE)
}
