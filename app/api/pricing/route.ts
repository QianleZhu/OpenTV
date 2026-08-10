// GET  = 当前生效的价目表(代码默认值 + 线上覆盖)。**任何登录用户都能看** ——
//        按钮上要标价,客户端拿这张表自己算,改时长/画质时价格才能当场变
//        (每改一下打一次接口既慢又抖)。
// PATCH = 改价,只有 ADMIN_EMAILS 名单内的账号能动。
//
// ⚠️ 这张表下发的是**我们的售价参数**(单价、汇率、倍率),不是供货渠道信息。
// 客户端算出来的积分数只用于展示;真正扣多少由服务端自己再算一遍(lib/credits/store.ts)。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { isPlatformAdmin } from "@/lib/admin"
import { jsonError } from "@/lib/http"
import { resolvePricing, setPriceOverride } from "@/lib/pricing/store"

export const runtime = "nodejs"

export async function GET(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return jsonError("未登录", 401)
  const table = await resolvePricing()
  // 不缓存:管理页改完要立即生效,这是这套设计的核心承诺
  return NextResponse.json(table, { headers: { "Cache-Control": "private, no-store" } })
}

export async function PATCH(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return jsonError("未登录", 401)
  if (!isPlatformAdmin(session.user.email)) return jsonError("没有权限", 403)

  const body = (await request.json().catch(() => null)) as
    | { key?: unknown; value?: unknown }
    | null
  const key = typeof body?.key === "string" ? body.key.trim() : ""
  if (!key) return jsonError("缺少 key", 400)

  // value 为 null = 删除覆盖 = 恢复代码默认值
  if (body?.value === null) {
    await setPriceOverride(key, null, session.user.id)
    return NextResponse.json({ ok: true, reset: true })
  }
  const value = Number(body?.value)
  if (!Number.isFinite(value) || value < 0) return jsonError("价格必须是非负数", 400)

  await setPriceOverride(key, value, session.user.id)
  return NextResponse.json({ ok: true })
}
