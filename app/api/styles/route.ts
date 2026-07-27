// GET = 列出工作区的风格(先幂等种入内置「电影感写实」预置)。风格 = 一组技巧的命名捆绑。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { resolveActiveOrganization } from "@/lib/active-org"
import { ensureOrgPresets, listStyles } from "@/lib/script/styles/store"

export async function GET(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })
  const organizationId = await resolveActiveOrganization(
    { userId: session.user.id, activeOrganizationId: session.session.activeOrganizationId },
    prisma,
  )
  if (!organizationId) return NextResponse.json({ error: "没有可用的工作区" }, { status: 403 })

  await ensureOrgPresets(organizationId, session.user.id)
  const styles = await listStyles(organizationId)
  return NextResponse.json({ styles }, { headers: { "Cache-Control": "private, no-store" } })
}
