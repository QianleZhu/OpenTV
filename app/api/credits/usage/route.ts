// GET = 我的用量统计(按天 / 按模型)。
//
// 这个接口 2026-08-06 时被判过「永远兑现不了」—— 那时数据源是供应商的额度接口,
// 它只给两个总数。现在积分是我们自己记的账,每笔都带 modelId 和时间,所以能给出明细。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { jsonError } from "@/lib/http"
import { getUsageSummary } from "@/lib/credits/usage"

export const runtime = "nodejs"

export async function GET(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return jsonError("未登录", 401)

  const raw = Number(new URL(request.url).searchParams.get("days"))
  // 只开放三个窗口:再长的区间在 30 天粒度的柱状图上读不出东西,还会拖慢查询
  const days = [7, 30, 90].includes(raw) ? raw : 30

  return NextResponse.json(await getUsageSummary(session.user.id, days), {
    headers: { "Cache-Control": "private, no-store" },
  })
}
