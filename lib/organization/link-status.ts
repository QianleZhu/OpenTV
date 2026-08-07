// 邀请链接「现在还能不能用」的**唯一判定处**。
//
// 单独成文件是为了能单测:invite-links.ts 是 server-only 且直连 prisma,
// 而这段判定是纯函数、没有副作用,不该被拖进数据库依赖里。
//
// 三道闸,踩到任何一道就不能再用;三道都是可选的,但建链接时默认给有效期——
// 一条永不过期的链接一旦外流就是长期敞口。
// 列表展示、公开页、兑换全都走这一处,免得三个地方各写一遍条件、漏改一处就出现
// 「页面说能用、点了说不能」。

export type LinkGates = {
  revokedAt: Date | null
  expiresAt: Date | null
  maxUses: number | null
  usedCount: number
}

export type LinkStatus = { active: true } | { active: false; reason: string }

export function linkStatus(link: LinkGates, now: Date = new Date()): LinkStatus {
  if (link.revokedAt) return { active: false, reason: "邀请链接已被撤销" }
  if (link.expiresAt && link.expiresAt.getTime() <= now.getTime()) {
    return { active: false, reason: "邀请链接已过期" }
  }
  if (link.maxUses != null && link.usedCount >= link.maxUses) {
    return { active: false, reason: "邀请链接的可用次数已用完" }
  }
  return { active: true }
}
