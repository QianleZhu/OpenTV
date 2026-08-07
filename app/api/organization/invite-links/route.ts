// 邀请链接的管理(owner / admin)。
//   GET    → 本工作区的链接列表(含已撤销/已过期,便于追溯是谁发过什么)
//   POST   {role, expiryDays?, maxUses?} → 建一条
//   DELETE ?id=… → 撤销(软失效,留痕)
//
// 公开的「查看邀请」与「接受邀请」在 /api/organization/invite/[code],不在这里 ——
// 那两个不需要是本组织成员(甚至查看时不需要登录)。

import { NextRequest, NextResponse } from "next/server"
import { jsonError } from "@/lib/http"
import { requireOrgManager } from "@/lib/organization/route-guard"
import { createInviteLink, listInviteLinks, revokeInviteLink } from "@/lib/organization/invite-links"
import { assignableByLink, isOrgRole } from "@/lib/organization/roles"

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } }

export async function GET(request: NextRequest) {
  const gate = await requireOrgManager(request)
  if (!gate.ok) return gate.response
  const links = await listInviteLinks(gate.organizationId)
  return NextResponse.json({ links }, NO_STORE)
}

export async function POST(request: NextRequest) {
  const gate = await requireOrgManager(request)
  if (!gate.ok) return gate.response

  const body = (await request.json().catch(() => null)) as
    | { role?: string; expiryDays?: number; maxUses?: number }
    | null
  const role = body?.role
  if (!isOrgRole(role) || !assignableByLink().includes(role)) {
    return jsonError("邀请链接不能授予该角色", 400)
  }

  try {
    const link = await createInviteLink({
      organizationId: gate.organizationId,
      createdById: gate.userId,
      role,
      expiryDays: typeof body?.expiryDays === "number" ? body.expiryDays : undefined,
      maxUses: typeof body?.maxUses === "number" ? body.maxUses : undefined,
    })
    return NextResponse.json({ link }, NO_STORE)
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : "创建失败", 400)
  }
}

export async function DELETE(request: NextRequest) {
  const gate = await requireOrgManager(request)
  if (!gate.ok) return gate.response
  const id = new URL(request.url).searchParams.get("id")
  if (!id) return jsonError("缺少 id", 400)

  const done = await revokeInviteLink(id, gate.organizationId)
  if (!done) return jsonError("链接不存在或已撤销", 404)
  return NextResponse.json({ ok: true }, NO_STORE)
}
