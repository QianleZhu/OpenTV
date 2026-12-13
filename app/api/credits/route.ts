// GET = 当前用户的站内积分余额，供应商额度由 AI 管理页单独查询。
//
// 两种状态:
//   configured=true  → balance 就是余额
//   configured=false → **平台**没配密钥(不是用户少填了什么)。前端据此提示联系管理员,
//                      别显示 0 让人以为是自己花光了
//
// 不缓存:余额是秒级敏感的(刚生成完就想看到少了多少),而且读的是自己库里一行主键查询。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { jsonError } from "@/lib/http"
import { platformKeyConfigured } from "@/lib/credentials/platform"
import { getBalance } from "@/lib/credits/store"

export const runtime = "nodejs"

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } }

/// 从当前登录用户的钱包读取站内积分余额。
export async function GET(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return jsonError("未登录", 401)

  if (!(await platformKeyConfigured())) {
    return NextResponse.json({ configured: false }, NO_STORE)
  }
  return NextResponse.json(
    { configured: true, balance: await getBalance(session.user.id) },
    NO_STORE,
  )
}
