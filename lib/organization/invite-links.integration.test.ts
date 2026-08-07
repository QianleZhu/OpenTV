// 邀请链接的端到端验证:建链接 → 公开 peek → 兑换 → 三道闸各自拦住。
//
// 打真实的本地 Postgres(不花钱,不调模型),所以默认跳过,要跑得显式开:
//   RUN_ORG_IT=1 npm test -- invite-links.integration
//
// 自建自清:只碰本测试造出来的组织与用户,跑完全删,不动库里的真实数据。
//
// `server-only` 在 vitest 里会抛(它只在 RSC 条件下解析成空模块),这里桩掉 ——
// 被测的是纯服务端逻辑,本来就不该被客户端 import,桩掉不削弱那道边界。
import { vi } from "vitest"
vi.mock("server-only", () => ({}))

import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { prisma } from "@/lib/db"
import {
  createInviteLink,
  generateInviteCode,
  getActiveInviteLink,
  peekInviteLink,
  redeemInviteLink,
  revokeInviteLink,
} from "./invite-links"
import { listMembers, roleOf } from "./members"

const RUN = process.env.RUN_ORG_IT === "1"
const d = RUN ? describe : describe.skip

const TAG = `orgit-${generateInviteCode().slice(0, 8)}`
let orgId = ""
let inviterId = ""
let joinerId = ""

async function makeUser(suffix: string) {
  const u = await prisma.user.create({
    data: { name: `${TAG}-${suffix}`, email: `${TAG}-${suffix}@example.invalid`, emailVerified: true },
  })
  return u.id
}

d("邀请链接(真实数据库)", () => {
  beforeAll(async () => {
    inviterId = await makeUser("inviter")
    joinerId = await makeUser("joiner")
    const org = await prisma.organization.create({ data: { name: `${TAG} 工作区`, type: "team" } })
    orgId = org.id
    await prisma.member.create({ data: { organizationId: orgId, userId: inviterId, role: "owner" } })
  })

  afterAll(async () => {
    // 顺序无所谓:外键都是 onDelete: Cascade,但显式删链接便于本地排查残留
    await prisma.orgInviteLink.deleteMany({ where: { organizationId: orgId } })
    await prisma.organization.deleteMany({ where: { id: orgId } })
    await prisma.user.deleteMany({ where: { id: { in: [inviterId, joinerId] } } })
  })

  it("建链接 → 未登录也能 peek 到组织名与邀请人,但只有这两样", async () => {
    const link = await createInviteLink({ organizationId: orgId, createdById: inviterId, role: "member" })
    const peek = await peekInviteLink(link.code)

    expect(peek?.active).toBe(true)
    expect(peek?.organization.name).toBe(`${TAG} 工作区`)
    expect(peek?.inviterName).toBe(`${TAG}-inviter`)
    // 链接可能被转发到任何地方 —— 泄露成员、项目、密钥都是事故
    expect(JSON.stringify(peek)).not.toContain("@example.invalid")
  })

  it("不存在的码返回 null(路由据此给 404,不是 500)", async () => {
    expect(await peekInviteLink("this-code-does-not-exist")).toBeNull()
  })

  it("同时只有一条有效链接:再建一条,旧的立刻作废", async () => {
    const first = await createInviteLink({ organizationId: orgId, createdById: inviterId, role: "member" })
    const second = await createInviteLink({ organizationId: orgId, createdById: inviterId, role: "admin" })

    expect((await peekInviteLink(first.code))?.active).toBe(false)
    expect((await peekInviteLink(second.code))?.active).toBe(true)

    const active = await getActiveInviteLink(orgId)
    expect(active?.code).toBe(second.code)
    expect(active?.role).toBe("admin")
  })

  it("旧链接作废后真的兑换不了 —— 不只是显示成灰的", async () => {
    const stale = await createInviteLink({ organizationId: orgId, createdById: inviterId, role: "member" })
    await createInviteLink({ organizationId: orgId, createdById: inviterId, role: "member" })

    const r = await redeemInviteLink(stale.code, await makeUser("stale-try"))
    expect(r.ok).toBe(false)
  })

  it("getActiveInviteLink 也会跳过过期/用满的行(它们 revokedAt 仍是 null)", async () => {
    const link = await createInviteLink({ organizationId: orgId, createdById: inviterId, role: "member" })
    await prisma.orgInviteLink.update({
      where: { id: link.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    })
    expect(await getActiveInviteLink(orgId)).toBeNull()
  })

  it("撤销当前链接后,工作区就没有可用链接了", async () => {
    const link = await createInviteLink({ organizationId: orgId, createdById: inviterId, role: "member" })
    expect((await getActiveInviteLink(orgId))?.code).toBe(link.code)
    await revokeInviteLink(link.id, orgId)
    expect(await getActiveInviteLink(orgId)).toBeNull()
  })

  it("兑换后真的成为成员,角色按链接设定,usedCount 记一次", async () => {
    const link = await createInviteLink({ organizationId: orgId, createdById: inviterId, role: "admin" })
    const result = await redeemInviteLink(link.code, joinerId)

    expect(result.ok).toBe(true)
    if (result.ok) expect(result.alreadyMember).toBe(false)
    expect(await roleOf(orgId, joinerId)).toBe("admin")

    const after = await peekInviteLink(link.code)
    expect(after?.active).toBe(true) // 不限次数,仍可用
    const row = await prisma.orgInviteLink.findUnique({ where: { code: link.code } })
    expect(row?.usedCount).toBe(1)

    const members = await listMembers(orgId, inviterId)
    expect(members.map((m) => m.userId).sort()).toEqual([inviterId, joinerId].sort())
  })

  it("已是成员再点一次:成功但不消耗次数(别人转发链接给他,不该报错吓人)", async () => {
    const link = await createInviteLink({
      organizationId: orgId,
      createdById: inviterId,
      role: "member",
      maxUses: 5,
    })
    await redeemInviteLink(link.code, joinerId)
    const before = await prisma.orgInviteLink.findUnique({ where: { code: link.code } })

    const again = await redeemInviteLink(link.code, joinerId)
    expect(again.ok).toBe(true)
    if (again.ok) expect(again.alreadyMember).toBe(true)

    const after = await prisma.orgInviteLink.findUnique({ where: { code: link.code } })
    expect(after?.usedCount).toBe(before?.usedCount)
  })

  it("撤销后立刻不能用", async () => {
    const link = await createInviteLink({ organizationId: orgId, createdById: inviterId, role: "member" })
    expect(await revokeInviteLink(link.id, orgId)).toBe(true)

    expect((await peekInviteLink(link.code))?.active).toBe(false)
    const r = await redeemInviteLink(link.code, await makeUser("revoked-try"))
    expect(r.ok).toBe(false)
  })

  it("撤销必须带对 organizationId —— 拿到别家链接 id 也撤不掉", async () => {
    const link = await createInviteLink({ organizationId: orgId, createdById: inviterId, role: "member" })
    expect(await revokeInviteLink(link.id, "some-other-org-id")).toBe(false)
    expect((await peekInviteLink(link.code))?.active).toBe(true)
  })

  it("过期的链接不能用", async () => {
    const link = await createInviteLink({ organizationId: orgId, createdById: inviterId, role: "member" })
    await prisma.orgInviteLink.update({
      where: { id: link.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    })
    expect((await peekInviteLink(link.code))?.active).toBe(false)
    const r = await redeemInviteLink(link.code, await makeUser("expired-try"))
    expect(r.ok).toBe(false)
  })

  it("用满次数后不能再用", async () => {
    const link = await createInviteLink({
      organizationId: orgId,
      createdById: inviterId,
      role: "member",
      maxUses: 1,
    })
    const first = await redeemInviteLink(link.code, await makeUser("use-1"))
    expect(first.ok).toBe(true)

    const second = await redeemInviteLink(link.code, await makeUser("use-2"))
    expect(second.ok).toBe(false)
    expect((await peekInviteLink(link.code))?.active).toBe(false)
  })

  it("并发兑换击不穿次数上限(条件自增,不是「先读再写」)", async () => {
    const link = await createInviteLink({
      organizationId: orgId,
      createdById: inviterId,
      role: "member",
      maxUses: 2,
    })
    const users = await Promise.all([1, 2, 3, 4, 5].map((i) => makeUser(`race-${i}`)))
    const results = await Promise.all(users.map((u) => redeemInviteLink(link.code, u)))

    expect(results.filter((r) => r.ok)).toHaveLength(2)
    const row = await prisma.orgInviteLink.findUnique({ where: { code: link.code } })
    expect(row?.usedCount).toBe(2)
    // 关键:成员数也只能多 2 个,不能出现「次数没超但人进来了」
    const members = await listMembers(orgId, inviterId)
    expect(members.filter((m) => m.name?.includes("race"))).toHaveLength(2)
  })

  it("邀请链接不能授予 owner", async () => {
    await expect(
      createInviteLink({ organizationId: orgId, createdById: inviterId, role: "owner" }),
    ).rejects.toThrow()
  })
})
