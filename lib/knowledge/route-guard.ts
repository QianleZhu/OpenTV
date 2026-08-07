import "server-only"

// 资料库路由的统一入口守卫:会话 + 活跃工作区。
//
// **别把它放进 route.ts 再 import** —— Next 的路由文件只允许导出 HTTP 方法
// 和少数几个配置字段,多导出一个函数会在构建时报错。

import type { NextRequest } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { jsonError } from "@/lib/http"
import { resolveActiveOrganization } from "@/lib/active-org"

export type KnowledgeGate =
  | { ok: false; response: Response }
  | { ok: true; organizationId: string; userId: string }

export async function requireKnowledgeAccess(request: NextRequest): Promise<KnowledgeGate> {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return { ok: false, response: jsonError("未登录", 401) }
  const organizationId = await resolveActiveOrganization(
    { userId: session.user.id, activeOrganizationId: session.session.activeOrganizationId },
    prisma,
  )
  if (!organizationId) return { ok: false, response: jsonError("没有可用的工作区", 403) }
  return { ok: true, organizationId, userId: session.user.id }
}
