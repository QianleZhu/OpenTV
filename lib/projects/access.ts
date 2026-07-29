import "server-only"

import { prisma } from "@/lib/db"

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
    select: { id: true },
  })
}
