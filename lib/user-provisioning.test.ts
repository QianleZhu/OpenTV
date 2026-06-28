import { describe, expect, it, vi } from "vitest"
import {
  buildHandleCandidates,
  provisionPersonalUser,
  provisionPersonalUserWithRollback,
  type ProvisioningDatabase,
  type ProvisioningTransaction,
} from "./user-provisioning"

describe("buildHandleCandidates", () => {
  it("normalizes an English display name", () => {
    expect(
      buildHandleCandidates("  Alice Smith  ", "alice@example.com", "user_12345678")[0],
    ).toBe("alice_smith")
  })

  it("falls back to the email prefix for a non-ASCII name", () => {
    expect(
      buildHandleCandidates("林深", "creator@example.com", "user_12345678")[0],
    ).toBe("creator")
  })

  it("bounds candidates and adds a stable user suffix", () => {
    const candidates = buildHandleCandidates(
      "A".repeat(100),
      "a@example.com",
      "cm1234567890abcdef",
    )

    expect(candidates.every((candidate) => candidate.length <= 40)).toBe(true)
    expect(candidates[1]).toMatch(/_90abcdef$/)
  })
})

describe("provisionPersonalUser", () => {
  it("retries a handle conflict and provisions the personal organization atomically", async () => {
    const tx: ProvisioningTransaction = {
      user: { update: vi.fn().mockResolvedValue({}) },
      organization: {
        upsert: vi.fn().mockResolvedValue({ id: "org-1" }),
      },
      member: { upsert: vi.fn().mockResolvedValue({}) },
    }
    const transaction = vi
      .fn()
      .mockRejectedValueOnce({ code: "P2002", meta: { target: ["handle"] } })
      .mockImplementation(async (run: (value: ProvisioningTransaction) => Promise<unknown>) => run(tx))
    const database = {
      $transaction: transaction,
    } as unknown as ProvisioningDatabase

    const handle = await provisionPersonalUser(
      { id: "cm1234567890abcdef", name: "Alice", email: "alice@example.com" },
      database,
    )

    expect(transaction).toHaveBeenCalledTimes(2)
    expect(handle).toMatch(/^alice_/)
    expect(tx.organization.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { slug: "personal-cm1234567890abcdef" } }),
    )
    expect(tx.member.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId_userId: {
            organizationId: "org-1",
            userId: "cm1234567890abcdef",
          },
        },
      }),
    )
  })

  it("does not retry unrelated database failures", async () => {
    const failure = new Error("database unavailable")
    const database = {
      $transaction: vi.fn().mockRejectedValue(failure),
    } as unknown as ProvisioningDatabase

    await expect(
      provisionPersonalUser(
        { id: "u1", name: "Alice", email: "alice@example.com" },
        database,
      ),
    ).rejects.toBe(failure)
    expect(database.$transaction).toHaveBeenCalledTimes(1)
  })
})

describe("provisionPersonalUserWithRollback", () => {
  it("removes the newly created user when personal setup fails", async () => {
    const failure = new Error("database unavailable")
    const deleteUser = vi.fn().mockResolvedValue({})
    const database = {
      user: { delete: deleteUser },
      $transaction: vi.fn().mockRejectedValue(failure),
    } as unknown as ProvisioningDatabase
    const user = { id: "u1", name: "Alice", email: "alice@example.com" }

    await expect(
      provisionPersonalUserWithRollback(user, database),
    ).rejects.toBe(failure)
    expect(deleteUser).toHaveBeenCalledWith({ where: { id: "u1" } })
  })
})
