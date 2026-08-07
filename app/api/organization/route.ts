// 我所属的工作区。
//   GET  → 列表 + 当前活跃的那个(组织切换器用)
//   POST {organizationId} → 切换活跃工作区(必须是自己已加入的)
//
// 「活跃工作区」决定了侧边栏看到哪些项目、技巧库、用哪把 AI 密钥
// (解析逻辑在 lib/active-org.ts,会校验成员资格,防止伪造 session 字段)。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { jsonError } from "@/lib/http"
import { resolveActiveOrganization } from "@/lib/active-org"
import { listMyOrganizations, roleOf } from "@/lib/organization/members"

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } }

export async function GET(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return jsonError("未登录", 401)

  const [organizations, activeId] = await Promise.all([
    listMyOrganizations(session.user.id),
    resolveActiveOrganization(
      { userId: session.user.id, activeOrganizationId: session.session.activeOrganizationId },
      prisma,
    ),
  ])
  return NextResponse.json({ organizations, activeId }, NO_STORE)
}

export async function POST(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return jsonError("未登录", 401)

  const body = (await request.json().catch(() => null)) as { organizationId?: string } | null
  if (!body?.organizationId) return jsonError("缺少 organizationId", 400)

  // 只能切到自己已加入的工作区:不校验的话,伪造一个 id 就能把活跃组织指向别人家
  const role = await roleOf(body.organizationId, session.user.id)
  if (!role) return jsonError("你不是该工作区的成员", 403)

  await auth.api.setActiveOrganization({
    headers: request.headers,
    body: { organizationId: body.organizationId },
  })
  return NextResponse.json({ ok: true }, NO_STORE)
}
