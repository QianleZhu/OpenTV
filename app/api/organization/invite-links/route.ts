// 邀请链接的管理(owner / admin)。
//   GET    → 当前生效的那一条(一个工作区同时只有一条),没有则 link: null
//   POST   {role, expiryDays?, maxUses?} → 建一条,**并把旧的那条撤掉**
//   DELETE ?id=… → 撤销(软失效,留痕)
//
// 公开的「查看邀请」与「接受邀请」在 /api/organization/invite/[code],不在这里 ——
// 那两个不需要是本组织成员(甚至查看时不需要登录)。

import { NextRequest, NextResponse } from "next/server"
import { jsonError } from "@/lib/http"
import { requireOrgManager } from "@/lib/organization/route-guard"
import { createInviteLink, getActiveInviteLink, revokeInviteLink } from "@/lib/organization/invite-links"
import { assignableByLink, isOrgRole } from "@/lib/organization/roles"

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } }

export async function GET(request: NextRequest) {
  const gate = await requireOrgManager(request)
  if (!gate.ok) return gate.response
  const link = await getActiveInviteLink(gate.organizationId)
  return NextResponse.json({ link }, NO_STORE)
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
