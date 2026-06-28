const MAX_HANDLE_LENGTH = 40

export type NewUserIdentity = {
  id: string
  name: string
  email: string
}

export type ProvisioningTransaction = {
  user: {
    update(args: unknown): Promise<unknown>
  }
  organization: {
    upsert(args: unknown): Promise<{ id: string }>
  }
  member: {
    upsert(args: unknown): Promise<unknown>
  }
}

export type ProvisioningDatabase = {
  user: {
    delete(args: unknown): Promise<unknown>
  }
  $transaction<T>(
    run: (transaction: ProvisioningTransaction) => Promise<T>,
  ): Promise<T>
}

function normalizeHandlePart(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_]/g, "")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_")
}

export function buildHandleCandidates(
  name: string,
  email: string,
  userId: string,
) {
  const emailPrefix = normalizeHandlePart(email.split("@")[0] || "")
  const fallbackSuffix = normalizeHandlePart(userId).slice(-8) || "account"
  const base = (
    normalizeHandlePart(name) ||
    emailPrefix ||
    `user_${fallbackSuffix}`
  ).slice(0, MAX_HANDLE_LENGTH)
  const suffixBase = base.slice(
    0,
    MAX_HANDLE_LENGTH - fallbackSuffix.length - 1,
  )

  return [
    ...new Set([
      base,
      `${suffixBase}_${fallbackSuffix}`,
      `user_${normalizeHandlePart(userId)}`.slice(0, MAX_HANDLE_LENGTH),
    ]),
  ]
}

function isHandleConflict(error: unknown) {
  if (!error || typeof error !== "object" || !("code" in error)) return false
  if (error.code !== "P2002") return false
  const metadata = "meta" in error ? error.meta : undefined
  if (!metadata || typeof metadata !== "object" || !("target" in metadata)) {
    return false
  }
  const target = metadata.target
  return Array.isArray(target)
    ? target.some((field) => String(field).includes("handle"))
    : String(target).includes("handle")
}

export async function provisionPersonalUser(
  user: NewUserIdentity,
  database: ProvisioningDatabase,
) {
  const candidates = buildHandleCandidates(user.name, user.email, user.id)
  const organizationSlug = `personal-${user.id}`
  const emailPrefix = normalizeHandlePart(user.email.split("@")[0] || "user")

  for (const handle of candidates) {
    try {
      await database.$transaction(async (transaction) => {
        await transaction.user.update({
          where: { id: user.id },
          data: { handle },
        })
        const organization = await transaction.organization.upsert({
          where: { slug: organizationSlug },
          update: {},
          create: {
            name: `${user.name || emailPrefix || "用户"} 的空间`,
            slug: organizationSlug,
            type: "personal",
          },
        })
        await transaction.member.upsert({
          where: {
            organizationId_userId: {
              organizationId: organization.id,
              userId: user.id,
            },
          },
          update: { role: "owner", deletedAt: null },
          create: {
            organizationId: organization.id,
            userId: user.id,
            role: "owner",
          },
        })
      })
      return handle
    } catch (error) {
      if (!isHandleConflict(error)) throw error
    }
  }

  throw new Error(`无法为用户 ${user.id} 分配唯一用户名`)
}

export async function provisionPersonalUserWithRollback(
  user: NewUserIdentity,
  database: ProvisioningDatabase,
) {
  try {
    return await provisionPersonalUser(user, database)
  } catch (provisioningError) {
    try {
      await database.user.delete({ where: { id: user.id } })
    } catch (rollbackError) {
      throw new AggregateError(
        [provisioningError, rollbackError],
        `用户 ${user.id} 初始化失败且无法回滚`,
      )
    }
    throw provisioningError
  }
}
