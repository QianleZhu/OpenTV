import "server-only"

import { prisma } from "@/lib/db"

/// 按 runId 取运行,并校验当前用户是其所属组织的成员(runId 级接口共用)
export async function findAccessibleRun(runId: string, userId: string) {
  return prisma.workflowRun.findFirst({
    where: {
      id: runId,
      project: {
        deletedAt: null,
        organization: {
          deletedAt: null,
          members: { some: { userId, deletedAt: null } },
        },
      },
    },
    select: { id: true, status: true, progress: true, error: true },
  })
}
