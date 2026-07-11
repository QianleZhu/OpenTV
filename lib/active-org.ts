// 解析当前用户的「活跃组织」：项目等资源都挂在组织下。
// 优先级：session 携带的 activeOrganizationId（须校验成员资格，防止伪造）
//   → 个人组织（type=personal，注册时自动创建）
//   → 任意有效成员关系（兼容旧版注册流程创建的账号）。
// 注意：按组织 type 而非 slug 命名约定回退——slug 规则历史上变过，不可依赖。

export type ActiveOrgDatabase = {
  member: {
    findFirst(args: unknown): Promise<{ organizationId: string } | null>
  }
}

export type ActiveOrgInput = {
  userId: string
  activeOrganizationId?: string | null
}

export async function resolveActiveOrganization(
  input: ActiveOrgInput,
  database: ActiveOrgDatabase,
): Promise<string | null> {
  if (input.activeOrganizationId) {
    const membership = await database.member.findFirst({
      where: {
        userId: input.userId,
        organizationId: input.activeOrganizationId,
        deletedAt: null,
      },
      select: { organizationId: true },
    })
    if (membership) return membership.organizationId
  }

  const personal = await database.member.findFirst({
    where: {
      userId: input.userId,
      deletedAt: null,
      organization: { type: "personal", deletedAt: null },
    },
    select: { organizationId: true },
  })
  if (personal) return personal.organizationId

  const any = await database.member.findFirst({
    where: {
      userId: input.userId,
      deletedAt: null,
      organization: { deletedAt: null },
    },
    orderBy: { createdAt: "asc" },
    select: { organizationId: true },
  })
  return any?.organizationId ?? null
}
