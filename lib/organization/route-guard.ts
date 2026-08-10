// 组织级路由的统一入口守卫(对标 lib/projects/access.ts 的 requireProjectAccess)。
//
// 组织级资源(成员、邀请链接…)不带 projectId,所以走
// 「会话 → 活跃组织 → 成员资格 + 角色」这条路。角色一并返回,免得每个路由再查一次。
//
// 注意 AI 密钥**不**是组织级资源:它是**全站一把**、由管理员在 /admin/ai 配
// (见 lib/credentials/platform.ts);用户花的是积分,而积分按人记,
// 走的是「会话 → 本人」,不经过这里。

import "server-only"

import type { NextRequest } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { jsonError } from "@/lib/http"
import { resolveActiveOrganization } from "@/lib/active-org"
import { roleOf } from "./members"
import { canManageInvites, type OrgRole } from "./roles"

export type OrgGate =
  | { ok: false; response: Response }
  | {
      ok: true
      userId: string
      organizationId: string
      role: OrgRole
    }

export async function requireOrgMember(request: NextRequest): Promise<OrgGate> {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return { ok: false, response: jsonError("未登录", 401) }

  const organizationId = await resolveActiveOrganization(
    { userId: session.user.id, activeOrganizationId: session.session.activeOrganizationId },
    prisma,
  )
  if (!organizationId) return { ok: false, response: jsonError("没有可用的工作区", 403) }

  const role = await roleOf(organizationId, session.user.id)
  // 活跃组织解析本身已经校验过成员资格,这里再拿一次角色;拿不到说明数据不一致
  if (!role) return { ok: false, response: jsonError("你不是该工作区的成员", 403) }

  return { ok: true, userId: session.user.id, organizationId, role }
}

/// 需要「能管理成员/邀请」的动作(owner / admin)
export async function requireOrgManager(request: NextRequest): Promise<OrgGate> {
  const gate = await requireOrgMember(request)
  if (!gate.ok) return gate
  if (!canManageInvites(gate.role)) {
    return { ok: false, response: jsonError("需要拥有者或管理员权限", 403) }
  }
  return gate
}
