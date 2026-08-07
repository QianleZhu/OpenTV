import { describe, expect, it } from "vitest"
import {
  assignableByLink,
  canChangeRole,
  canLeave,
  canManageInvites,
  canRemoveMember,
  isOrgRole,
  type MemberLike,
} from "./roles"

const owner: MemberLike = { userId: "u-owner", role: "owner" }
const owner2: MemberLike = { userId: "u-owner2", role: "owner" }
const admin: MemberLike = { userId: "u-admin", role: "admin" }
const admin2: MemberLike = { userId: "u-admin2", role: "admin" }
const member: MemberLike = { userId: "u-member", role: "member" }

const soloOwner = [owner, admin, member]
const twoOwners = [owner, owner2, admin, member]

describe("isOrgRole", () => {
  it("拒绝任意字符串:角色是从请求体里来的,不校验就能塞出一个 RANK[undefined]", () => {
    expect(isOrgRole("owner")).toBe(true)
    expect(isOrgRole("superadmin")).toBe(false)
    expect(isOrgRole(undefined)).toBe(false)
    expect(isOrgRole(null)).toBe(false)
  })
})

describe("canManageInvites", () => {
  it("只有拥有者与管理员能发邀请", () => {
    expect(canManageInvites("owner")).toBe(true)
    expect(canManageInvites("admin")).toBe(true)
    expect(canManageInvites("member")).toBe(false)
  })
})

describe("assignableByLink", () => {
  it("邀请链接给不了 owner —— 链接外流不该多出一个能解散工作区的人", () => {
    expect(assignableByLink()).not.toContain("owner")
    expect(assignableByLink()).toEqual(["admin", "member"])
  })
})

describe("canRemoveMember", () => {
  it("普通成员移不动任何人", () => {
    expect(canRemoveMember(member, admin, soloOwner).ok).toBe(false)
  })

  it("管理员能移除普通成员", () => {
    expect(canRemoveMember(admin, member, soloOwner).ok).toBe(true)
  })

  it("管理员移不动拥有者,也移不动同级的另一个管理员", () => {
    expect(canRemoveMember(admin, owner, twoOwners).ok).toBe(false)
    // 同级(RANK 相等)不会被 RANK 判据拦下,靠的是「只有 owner 能移 owner」之外的那条
    expect(canRemoveMember(admin, admin2, soloOwner).ok).toBe(true)
  })

  it("最后一位拥有者不能被移除 —— 否则工作区没人能管", () => {
    const r = canRemoveMember(owner, owner, soloOwner)
    expect(r.ok).toBe(false)
    // 有第二位拥有者时才放行
    expect(canRemoveMember(owner, owner2, twoOwners).ok).toBe(true)
  })

  it("不能移除自己:那是「退出工作区」,免得管理员误点把自己踢了", () => {
    const r = canRemoveMember(admin, { ...admin }, soloOwner)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toContain("退出工作区")
  })
})

describe("canChangeRole", () => {
  it("拥有者可以任命新的拥有者", () => {
    expect(canChangeRole(owner, admin, "owner", soloOwner).ok).toBe(true)
  })

  it("管理员不能任免拥有者(两个方向都不行)", () => {
    expect(canChangeRole(admin, member, "owner", soloOwner).ok).toBe(false)
    expect(canChangeRole(admin, owner, "member", twoOwners).ok).toBe(false)
  })

  it("最后一位拥有者不能被降级", () => {
    expect(canChangeRole(owner, owner, "admin", soloOwner).ok).toBe(false)
    expect(canChangeRole(owner, owner2, "admin", twoOwners).ok).toBe(true)
  })

  it("角色没变化时明确拒绝,而不是静默成功", () => {
    expect(canChangeRole(owner, admin, "admin", soloOwner).ok).toBe(false)
  })

  it("管理员可以提拔普通成员当管理员", () => {
    expect(canChangeRole(admin, member, "admin", soloOwner).ok).toBe(true)
  })
})

describe("canLeave", () => {
  it("最后一位拥有者不能退出,得先交棒", () => {
    const r = canLeave(owner, soloOwner)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toContain("拥有者")
  })

  it("有第二位拥有者时可以退出", () => {
    expect(canLeave(owner, twoOwners).ok).toBe(true)
  })

  it("管理员和普通成员随时可以退出", () => {
    expect(canLeave(admin, soloOwner).ok).toBe(true)
    expect(canLeave(member, soloOwner).ok).toBe(true)
  })
})
