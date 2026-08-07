// 组织邀请链接:建码 / 校验 / 兑换。
//
// 与 better-auth 的 Invitation(发给某邮箱、一次性)并存但语义不同:这里是
// **一条链接、谁拿到谁能用**,分享到群里即可。
//
// ⚠️ 这条链接**只把人加进组织,不放开注册**。没有账号的人点了会被引导去登录/注册,
// 注册照旧要过 INVITE_CODES 门禁——生成能力花的是真钱,不能因为一条链接外流就对全网敞开。
//
// 失效有三道闸,任何一道踩到就不能再用:撤销(revokedAt)、过期(expiresAt)、
// 用满(usedCount >= maxUses)。三道都是可选的,但建链接时默认给有效期——
// 一条永不过期的链接一旦外流就是长期敞口。

import "server-only"

import { randomBytes } from "node:crypto"
import { prisma } from "@/lib/db"
import { assignableByLink, isOrgRole, type OrgRole } from "./roles"
import { linkStatus } from "./link-status"

/// 默认有效期(天)。UI 可选其它档,但不提供「永不过期」——见文件头注
export const DEFAULT_EXPIRY_DAYS = 7

/// 邀请码:22 个 URL 安全字符(128 bit 随机),不可猜。
/// 不用 cuid:cuid 含时间戳与计数器,可预测性比纯随机差,而这串是唯一凭证。
export function generateInviteCode(): string {
  return randomBytes(16).toString("base64url")
}

export type InviteLinkView = {
  id: string
  code: string
  role: OrgRole
  expiresAt: string | null
  maxUses: number | null
  usedCount: number
  revokedAt: string | null
  createdAt: string
  createdByName: string | null
  /// 现在还能不能用(三道闸的综合结果)
  active: boolean
}

type LinkRow = {
  id: string
  code: string
  role: string
  expiresAt: Date | null
  maxUses: number | null
  usedCount: number
  revokedAt: Date | null
  createdAt: Date
  createdBy?: { name: string | null } | null
}

/// 链接当前是否可用 —— 判定在 ./link-status(纯函数,单独成文件是为了能单测)。
/// 这里再导一次,让调用方不必关心它被拆去了哪
export { linkStatus }

function toView(row: LinkRow, now = new Date()): InviteLinkView {
  return {
    id: row.id,
    code: row.code,
    role: isOrgRole(row.role) ? row.role : "member",
    expiresAt: row.expiresAt?.toISOString() ?? null,
    maxUses: row.maxUses,
    usedCount: row.usedCount,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    createdByName: row.createdBy?.name ?? null,
    active: linkStatus(row, now).active,
  }
}

/// 当前生效的那一条(**一个组织同时只有一条**),没有就返回 null。
///
/// 撤销/过期的行留在库里备查,但不往外给 —— 一个只能有一条有效链接的功能,
/// 列出全部历史只会把页面占满,还让人分不清哪条是现在该发出去的。
export async function getActiveInviteLink(organizationId: string): Promise<InviteLinkView | null> {
  const rows = await prisma.orgInviteLink.findMany({
    where: { organizationId, revokedAt: null },
    orderBy: { createdAt: "desc" },
    include: { createdBy: { select: { name: true } } },
  })
  // 过期/用满的行 revokedAt 仍是 null,得过一遍 linkStatus 才知道还能不能用
  const live = rows.find((r) => linkStatus(r).active)
  return live ? toView(live) : null
}

/// 建一条新链接。**会先把这个组织已有的链接全部撤销** —— 同时只留一条有效链接:
/// 多条并存时没人说得清哪条发给了谁,想收回某个人的入口只能挨条试。
/// 旧行不删,只置 revokedAt,谁在什么时候发过什么还查得到。
export async function createInviteLink(input: {
  organizationId: string
  createdById: string
  role: OrgRole
  expiryDays?: number | null
  maxUses?: number | null
}): Promise<InviteLinkView> {
  // owner 不能经链接授予:一条链接可能被转发到任何地方,不该多出一个能解散组织的人
  if (!assignableByLink().includes(input.role)) {
    throw new Error("邀请链接不能授予该角色")
  }
  const days = input.expiryDays ?? DEFAULT_EXPIRY_DAYS
  // 同一个事务:不能出现「旧的撤了、新的没建出来」,那会让工作区一条链接都没有
  const row = await prisma.$transaction(async (tx) => {
    await tx.orgInviteLink.updateMany({
      where: { organizationId: input.organizationId, revokedAt: null },
      data: { revokedAt: new Date() },
    })
    return tx.orgInviteLink.create({
      data: {
        organizationId: input.organizationId,
        createdById: input.createdById,
        code: generateInviteCode(),
        role: input.role,
        expiresAt: days > 0 ? new Date(Date.now() + days * 86_400_000) : null,
        maxUses: input.maxUses && input.maxUses > 0 ? input.maxUses : null,
      },
      include: { createdBy: { select: { name: true } } },
    })
  })
  return toView(row)
}

export async function revokeInviteLink(id: string, organizationId: string): Promise<boolean> {
  // 带上 organizationId:防止拿别的组织的链接 id 来撤销
  const res = await prisma.orgInviteLink.updateMany({
    where: { id, organizationId, revokedAt: null },
    data: { revokedAt: new Date() },
  })
  return res.count > 0
}

export type InvitePeek = {
  code: string
  role: OrgRole
  organization: { id: string; name: string }
  inviterName: string | null
  /// 邀请人头像。没配就是 null,前端回落到默认头像 —— 公开页要有张脸才像回事
  inviterImage: string | null
  active: boolean
  /// 不可用时的原因(公开页据此显示「已过期/已撤销/已用完」)
  reason?: string
}

/// 公开查看(**不需要登录**):只返回组织名 + 邀请人的名字与头像,
/// 不泄露邮箱、成员列表、项目等任何其它内容 —— 链接可能被转发到任何地方。
export async function peekInviteLink(code: string): Promise<InvitePeek | null> {
  const row = await prisma.orgInviteLink.findUnique({
    where: { code },
    include: {
      organization: { select: { id: true, name: true, deletedAt: true } },
      createdBy: { select: { name: true, image: true } },
    },
  })
  if (!row || row.organization.deletedAt) return null
  const status = linkStatus(row)
  return {
    code: row.code,
    role: isOrgRole(row.role) ? row.role : "member",
    organization: { id: row.organization.id, name: row.organization.name },
    inviterName: row.createdBy?.name ?? null,
    inviterImage: row.createdBy?.image ?? null,
    active: status.active,
    ...(status.active ? {} : { reason: status.reason }),
  }
}

export type RedeemResult =
  | { ok: true; organizationId: string; organizationName: string; alreadyMember: boolean }
  | { ok: false; error: string }

/// 兑换:把当前用户加进组织。要求已登录(userId 由路由从会话取)。
///
/// 并发安全:三道闸的检查与 usedCount 自增放在同一个事务里,并且自增用带条件的
/// updateMany —— 两个人同时点「接受邀请」时,次数上限不会被击穿。
export async function redeemInviteLink(code: string, userId: string): Promise<RedeemResult> {
  const link = await prisma.orgInviteLink.findUnique({
    where: { code },
    include: { organization: { select: { id: true, name: true, deletedAt: true } } },
  })
  if (!link || link.organization.deletedAt) return { ok: false, error: "邀请链接不存在" }

  const status = linkStatus(link)
  if (!status.active) return { ok: false, error: status.reason }

  const existing = await prisma.member.findFirst({
    where: { organizationId: link.organizationId, userId, deletedAt: null },
    select: { id: true },
  })
  // 已经是成员:直接当成功,别报错。用户的诉求是「进这个工作区」,他已经在里面了。
  // 也不消耗次数——同一个人反复点不该把名额吃光。
  if (existing) {
    return {
      ok: true,
      organizationId: link.organizationId,
      organizationName: link.organization.name,
      alreadyMember: true,
    }
  }

  const role = isOrgRole(link.role) ? link.role : "member"
  try {
    await prisma.$transaction(async (tx) => {
      // 条件自增:maxUses 为空则不限;否则只有「用量仍小于上限」时才自增成功。
      // 抢不到名额的那个请求 count=0,抛错回滚,不会建出成员。
      const claimed = await tx.orgInviteLink.updateMany({
        where: {
          id: link.id,
          revokedAt: null,
          ...(link.maxUses != null ? { usedCount: { lt: link.maxUses } } : {}),
        },
        data: { usedCount: { increment: 1 } },
      })
      if (claimed.count === 0) throw new Error("邀请链接的可用次数已用完")

      await tx.member.create({
        data: { organizationId: link.organizationId, userId, role },
      })
    })
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "加入失败,请重试" }
  }

  return {
    ok: true,
    organizationId: link.organizationId,
    organizationName: link.organization.name,
    alreadyMember: false,
  }
}
