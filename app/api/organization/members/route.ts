// 当前工作区的成员管理。
//   GET    → 成员列表(任何成员可看:同一个工作区里彼此可见)
//   PATCH  {userId, role}  → 改角色(owner/admin)
//   DELETE ?userId=…       → 移除成员(owner/admin);?self=1 → 自己退出(任何成员)
//
// 规则判定(最后一个 owner 不能被移除/降级、不能动比自己权限高的人…)全在
// lib/organization/roles.ts,这里只做取会话与分发。

import { NextRequest, NextResponse } from "next/server"
import { jsonError } from "@/lib/http"
import { requireOrgManager, requireOrgMember } from "@/lib/organization/route-guard"
import { changeMemberRole, leaveOrganization, listMembers, removeMember } from "@/lib/organization/members"
import { isOrgRole } from "@/lib/organization/roles"

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } }

export async function GET(request: NextRequest) {
  const gate = await requireOrgMember(request)
  if (!gate.ok) return gate.response
  const members = await listMembers(gate.organizationId, gate.userId)
  return NextResponse.json({ members, myRole: gate.role }, NO_STORE)
}

export async function PATCH(request: NextRequest) {
  const gate = await requireOrgManager(request)
  if (!gate.ok) return gate.response

  const body = (await request.json().catch(() => null)) as { userId?: string; role?: string } | null
  if (!body?.userId) return jsonError("缺少 userId", 400)
  if (!isOrgRole(body.role)) return jsonError("角色不合法", 400)

  const result = await changeMemberRole(gate.organizationId, gate.userId, body.userId, body.role)
  if (!result.ok) return jsonError(result.error, 403)
  return NextResponse.json({ ok: true }, NO_STORE)
}

export async function DELETE(request: NextRequest) {
  const url = new URL(request.url)
  // 自己退出:任何成员都能做,不需要管理权限,所以先分流再选守卫
  if (url.searchParams.get("self") === "1") {
    const gate = await requireOrgMember(request)
    if (!gate.ok) return gate.response
    const result = await leaveOrganization(gate.organizationId, gate.userId)
    if (!result.ok) return jsonError(result.error, 403)
    return NextResponse.json({ ok: true }, NO_STORE)
  }

  const gate = await requireOrgManager(request)
  if (!gate.ok) return gate.response
  const userId = url.searchParams.get("userId")
  if (!userId) return jsonError("缺少 userId", 400)

  const result = await removeMember(gate.organizationId, gate.userId, userId)
  if (!result.ok) return jsonError(result.error, 403)
  return NextResponse.json({ ok: true }, NO_STORE)
}
