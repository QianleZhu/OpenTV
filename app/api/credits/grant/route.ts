// POST = 给某个账号发积分。**管理员专用**,按邮箱找人。
//
// 支付通道还没接,所以这是积分进账的唯一入口 —— 没有它,走平台密钥的人余额永远是 0、
// 一次都生成不了。等接了微信/支付宝,订单回调再调 grantCredits(带订单号做幂等键)。
//
// 为什么按邮箱而不是 userId:发放是人工动作,手边有的是邮箱,不是 CUID。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { isPlatformAdmin } from "@/lib/admin"
import { prisma } from "@/lib/db"
import { jsonError } from "@/lib/http"
import { grantCredits } from "@/lib/credits/store"

export const runtime = "nodejs"

export async function POST(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return jsonError("未登录", 401)
  if (!isPlatformAdmin(session.user.email)) return jsonError("没有权限", 403)

  const body = (await request.json().catch(() => null)) as
    | { email?: unknown; amount?: unknown; note?: unknown }
    | null
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : ""
  const amount = Number(body?.amount)
  if (!email) return jsonError("缺少邮箱", 400)
  if (!Number.isInteger(amount) || amount <= 0) return jsonError("发放数量必须是正整数积分", 400)

  const user = await prisma.user.findFirst({
    where: { email, deletedAt: null },
    select: { id: true, email: true, name: true },
  })
  if (!user) return jsonError(`找不到账号 ${email}`, 404)

  const balance = await grantCredits({
    userId: user.id,
    amount,
    note: typeof body?.note === "string" && body.note.trim() ? body.note.trim() : "管理员发放",
  })

  return NextResponse.json({ ok: true, email: user.email, name: user.name, balance })
}
