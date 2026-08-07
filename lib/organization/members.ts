// 组织成员的读写。规则判定在 roles.ts(纯函数、可单测),这里只负责取数与落库。
//
// 第一版是全有全无:成为成员 = 能访问该组织的全部项目与技巧库
// (真正的守卫在 lib/projects/access.ts,判的是组织成员资格)。

import "server-only"

import { prisma } from "@/lib/db"
import {
  canChangeRole,
  canLeave,
  canRemoveMember,
  isOrgRole,
  type MemberLike,
  type OrgRole,
} from "./roles"

export type MemberView = {
  id: string
  userId: string
  role: OrgRole
  name: string | null
  email: string
  image: string | null
  joinedAt: string
  /// 是不是当前登录的这个人(UI 据此标「你」并禁掉自我移除)
  isSelf: boolean
}

export async function listMembers(organizationId: string, viewerId: string): Promise<MemberView[]> {
  const rows = await prisma.member.findMany({
    where: { organizationId, deletedAt: null },
    orderBy: [{ createdAt: "asc" }],
    include: { user: { select: { id: true, name: true, email: true, image: true } } },
  })
  return rows.map((r) => ({
    id: r.id,
    userId: r.userId,
    role: isOrgRole(r.role) ? r.role : "member",
    name: r.user.name,
    email: r.user.email,
    image: r.user.image,
    joinedAt: r.createdAt.toISOString(),
    isSelf: r.userId === viewerId,
  }))
}

/// 规则判定要看「组织里所有人」(最后一个 owner 之类的判断),所以统一先取全量
async function loadRoster(organizationId: string): Promise<MemberLike[]> {
  const rows = await prisma.member.findMany({
    where: { organizationId, deletedAt: null },
    select: { userId: true, role: true },
  })
  return rows.map((r) => ({ userId: r.userId, role: isOrgRole(r.role) ? r.role : "member" }))
}

function find(roster: MemberLike[], userId: string): MemberLike | undefined {
  return roster.find((m) => m.userId === userId)
}

export type MutationResult = { ok: true } | { ok: false; error: string }

export async function removeMember(
  organizationId: string,
  actorUserId: string,
  targetUserId: string,
): Promise<MutationResult> {
  const roster = await loadRoster(organizationId)
  const actor = find(roster, actorUserId)
  const target = find(roster, targetUserId)
  if (!actor) return { ok: false, error: "你不是该工作区的成员" }
  if (!target) return { ok: false, error: "该成员不存在" }

  const verdict = canRemoveMember(actor, target, roster)
  if (!verdict.ok) return { ok: false, error: verdict.reason }

  // 软删除:留痕,且历史数据(项目里的 createdById 等)不会悬空
  await prisma.member.updateMany({
    where: { organizationId, userId: targetUserId, deletedAt: null },
    data: { deletedAt: new Date() },
  })
  return { ok: true }
}

export async function changeMemberRole(
  organizationId: string,
  actorUserId: string,
  targetUserId: string,
  next: OrgRole,
): Promise<MutationResult> {
  const roster = await loadRoster(organizationId)
  const actor = find(roster, actorUserId)
  const target = find(roster, targetUserId)
  if (!actor) return { ok: false, error: "你不是该工作区的成员" }
  if (!target) return { ok: false, error: "该成员不存在" }

  const verdict = canChangeRole(actor, target, next, roster)
  if (!verdict.ok) return { ok: false, error: verdict.reason }

  await prisma.member.updateMany({
    where: { organizationId, userId: targetUserId, deletedAt: null },
    data: { role: next },
  })
  return { ok: true }
}

export async function leaveOrganization(
  organizationId: string,
  userId: string,
): Promise<MutationResult> {
  const roster = await loadRoster(organizationId)
  const actor = find(roster, userId)
  if (!actor) return { ok: false, error: "你不是该工作区的成员" }

  const verdict = canLeave(actor, roster)
  if (!verdict.ok) return { ok: false, error: verdict.reason }

  await prisma.member.updateMany({
    where: { organizationId, userId, deletedAt: null },
    data: { deletedAt: new Date() },
  })
  return { ok: true }
}

/// 当前用户在该组织的角色(路由做权限判断用)
export async function roleOf(organizationId: string, userId: string): Promise<OrgRole | null> {
  const row = await prisma.member.findFirst({
    where: { organizationId, userId, deletedAt: null },
    select: { role: true },
  })
  if (!row) return null
  return isOrgRole(row.role) ? row.role : "member"
}

/// 当前用户所属的全部组织(切换器用)
export async function listMyOrganizations(userId: string) {
  const rows = await prisma.member.findMany({
    where: { userId, deletedAt: null, organization: { deletedAt: null } },
    orderBy: { createdAt: "asc" },
    include: {
      organization: { select: { id: true, name: true, type: true, _count: { select: { members: true } } } },
    },
  })
  return rows.map((r) => ({
    id: r.organization.id,
    name: r.organization.name,
    type: r.organization.type,
    role: isOrgRole(r.role) ? r.role : ("member" as OrgRole),
    memberCount: r.organization._count.members,
  }))
}
