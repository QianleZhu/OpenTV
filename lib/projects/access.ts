import "server-only"

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { jsonError } from "@/lib/http"

/// 校验当前用户是项目所属组织的成员;返回项目(仅 id)或 null。
/// 项目级接口(画布 / storyboard / 资产 / chat 等)共用,替代各路由里重复的成员判断。
export async function findAccessibleProject(projectId: string, userId: string) {
  return prisma.project.findFirst({
    where: {
      id: projectId,
      deletedAt: null,
      organization: {
        deletedAt: null,
        members: { some: { userId, deletedAt: null } },
      },
    },
    // organizationId:项目归属哪个工作区(素材、技巧库按它取)。
    // **AI 密钥不看它** —— 密钥挂在人身上,取的是当前操作者本人的
    select: { id: true, organizationId: true, kind: true },
  })
}

/// 项目级 API 路由的统一入口守卫:取会话 + 校验项目归属,一步到位。
/// 用法(替代各路由手抄的「取 session→401→findAccessibleProject→404」四行):
///   const gate = await requireProjectAccess(request, projectId)
///   if (!gate.ok) return gate.response
///   const { session, project } = gate
/// 返回判别联合:失败带现成的 401/404 响应,成功带完整 session + project。
export async function requireProjectAccess(request: Request, projectId: string) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return { ok: false as const, response: jsonError("未登录", 401) }
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) return { ok: false as const, response: jsonError("项目不存在或无权访问", 404) }
  return { ok: true as const, session, project }
}
