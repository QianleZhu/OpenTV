import { afterEach, describe, expect, it } from "vitest"
import {
  inviteCodes,
  inviteRejectionMessage,
  inviteRequired,
  verifyInviteCode,
} from "./invite"

const originalCodes = process.env.INVITE_CODES
const originalNodeEnv = process.env.NODE_ENV

function setEnv(codes: string | undefined, nodeEnv?: string) {
  if (codes === undefined) delete process.env.INVITE_CODES
  else process.env.INVITE_CODES = codes
  if (nodeEnv !== undefined) {
    ;(process.env as Record<string, string>).NODE_ENV = nodeEnv
  }
}

afterEach(() => {
  setEnv(originalCodes, originalNodeEnv)
})

describe("inviteCodes", () => {
  it("splits a comma separated list and trims blanks", () => {
    setEnv(" A-1 , B-2 ,, ")
    expect(inviteCodes()).toEqual(["A-1", "B-2"])
  })

  it("is empty when unset", () => {
    setEnv(undefined, "development")
    expect(inviteCodes()).toEqual([])
  })
})

describe("inviteRequired", () => {
  it("is off in development when no code is configured", () => {
    setEnv(undefined, "development")
    expect(inviteRequired()).toBe(false)
  })

  it("is on as soon as a code is configured", () => {
    setEnv("OPENTV-TEST", "development")
    expect(inviteRequired()).toBe(true)
  })

  it("is on in production even without a configured code (fail closed)", () => {
    setEnv(undefined, "production")
    expect(inviteRequired()).toBe(true)
  })
})

describe("verifyInviteCode", () => {
  it("accepts anything while the gate is off", () => {
    setEnv(undefined, "development")
    expect(verifyInviteCode(undefined)).toBe(true)
  })

  it("accepts a configured code ignoring case, spaces and dashes", () => {
    setEnv("OPENTV-ZS4V-D7GR", "development")
    expect(verifyInviteCode("OPENTV-ZS4V-D7GR")).toBe(true)
    expect(verifyInviteCode("opentv zs4v d7gr")).toBe(true)
    expect(verifyInviteCode("opentvzs4vd7gr")).toBe(true)
  })

  it("accepts any code from the list", () => {
    setEnv("CODE-A,CODE-B", "development")
    expect(verifyInviteCode("CODE-B")).toBe(true)
  })

  it("rejects a wrong, empty or non-string code", () => {
    setEnv("CODE-A", "development")
    expect(verifyInviteCode("CODE-C")).toBe(false)
    expect(verifyInviteCode("")).toBe(false)
    expect(verifyInviteCode("   ")).toBe(false)
    expect(verifyInviteCode(undefined)).toBe(false)
    expect(verifyInviteCode(123)).toBe(false)
  })

  it("rejects everything in production when no code is configured", () => {
    setEnv(undefined, "production")
    expect(verifyInviteCode("anything")).toBe(false)
    expect(inviteRejectionMessage()).toBe("本站暂未开放注册")
  })

  it("explains a wrong code when codes exist", () => {
    setEnv("CODE-A", "production")
    expect(inviteRejectionMessage()).toContain("邀请码不正确")
  })
})
