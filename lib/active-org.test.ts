import { describe, expect, it } from "vitest"
import {
  resolveActiveOrganization,
  type ActiveOrgDatabase,
} from "./active-org"

type MemberRow = {
  organizationId: string
  userId: string
  organizationType?: "personal" | "team"
}

function fakeDatabase(rows: MemberRow[]): ActiveOrgDatabase {
  return {
    member: {
      async findFirst(args) {
        const where = (args as { where: Record<string, unknown> }).where
        const match = rows.find((row) => {
          if (where.userId !== row.userId) return false
          if ("organizationId" in where) {
            return where.organizationId === row.organizationId
          }
          const organization = where.organization as
            | { type?: string }
            | undefined
          if (organization?.type) {
            return organization.type === (row.organizationType ?? "team")
          }
          return true
        })
        return match ? { organizationId: match.organizationId } : null
      },
    },
  }
}

describe("resolveActiveOrganization", () => {
  it("uses the session's active organization when the user is a member", async () => {
    const db = fakeDatabase([{ organizationId: "org-team", userId: "u1" }])
    const result = await resolveActiveOrganization(
      { userId: "u1", activeOrganizationId: "org-team" },
      db,
    )
    expect(result).toBe("org-team")
  })

  it("falls back to the personal organization when active org is missing", async () => {
    const db = fakeDatabase([
      {
        organizationId: "org-personal",
        userId: "u1",
        organizationType: "personal",
      },
    ])
    const result = await resolveActiveOrganization(
      { userId: "u1", activeOrganizationId: null },
      db,
    )
    expect(result).toBe("org-personal")
  })

  it("falls back when the user is not a member of the claimed active org", async () => {
    const db = fakeDatabase([
      {
        organizationId: "org-personal",
        userId: "u1",
        organizationType: "personal",
      },
    ])
    const result = await resolveActiveOrganization(
      { userId: "u1", activeOrganizationId: "org-not-mine" },
      db,
    )
    expect(result).toBe("org-personal")
  })

  it("falls back to any membership when the user has no personal org", async () => {
    // 旧版注册流程创建的账号:组织存在但 type/slug 不符合新约定
    const db = fakeDatabase([
      { organizationId: "org-legacy", userId: "u1", organizationType: "team" },
    ])
    const result = await resolveActiveOrganization(
      { userId: "u1", activeOrganizationId: null },
      db,
    )
    expect(result).toBe("org-legacy")
  })

  it("returns null when the user has no organization at all", async () => {
    const db = fakeDatabase([])
    const result = await resolveActiveOrganization(
      { userId: "u1", activeOrganizationId: null },
      db,
    )
    expect(result).toBeNull()
  })
})
