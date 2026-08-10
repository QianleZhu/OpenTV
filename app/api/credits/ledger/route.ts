// GET = 我的积分流水(账单页用)。游标分页,时间倒序。
//
// 为什么这条能给出「分模型明细」,而 /api/credits 给不出:
// 供应商的额度接口只有「已用 / 剩余」两个总数,分不出模型 —— 账单页原来的注释说得对。
// 但**积分是我们自己记的账**,每一笔都带 modelId 和计价快照,所以分得出。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { jsonError } from "@/lib/http"
import { listLedger } from "@/lib/credits/store"

export const runtime = "nodejs"

export async function GET(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return jsonError("未登录", 401)

  const url = new URL(request.url)
  const limit = Number(url.searchParams.get("limit")) || 50
  const cursor = url.searchParams.get("cursor") ?? undefined

  const { rows, nextCursor } = await listLedger({ userId: session.user.id, limit, cursor })

  return NextResponse.json(
    {
      rows: rows.map((r) => ({
        id: r.id,
        delta: r.delta,
        balanceAfter: r.balanceAfter,
        kind: r.kind,
        modelId: r.modelId,
        detail: r.detail,
        projectId: r.projectId,
        note: r.note,
        createdAt: r.createdAt.toISOString(),
      })),
      nextCursor,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  )
}
