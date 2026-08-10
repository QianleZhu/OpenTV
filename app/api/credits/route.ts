// GET = 「我还剩多少积分」。
//
// 2026-08-10 起这里只回**我们自己的**积分余额:
//   · 不再查供应商额度接口(以前要同时表达两种钱,单位与归属都不同,谁也说不清);
//   · 不再有「用户自带密钥」这一支 —— 密钥全站一把、由管理员配,所有人一律走积分。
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
