// 读取已保存的平台密钥对应的供应商余额，供 AI 管理页诊断。

import { NextRequest, NextResponse } from "next/server"
import { isPlatformAdmin } from "@/lib/admin"
import { createEvolinkClient } from "@/lib/ai/evolink"
import { auth } from "@/lib/auth"
import { resolvePlatformCredentials } from "@/lib/credentials/platform"
import { jsonError } from "@/lib/http"

/// 仅管理员可以实时查询平台账户和当前密钥的剩余额度。
export async function GET(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return jsonError("未登录", 401)
  if (!isPlatformAdmin(session.user.email)) return jsonError("没有权限", 403)

  const headers = { "Cache-Control": "private, no-store" }
  try {
    const credentials = await resolvePlatformCredentials()
    if (!credentials) return jsonError("请先保存平台 API Key", 400)

    const balance = await createEvolinkClient(credentials).getCredits()
    return NextResponse.json({ ...balance, checkedAt: new Date().toISOString() }, { headers })
  } catch (error) {
    const message = error instanceof Error ? error.message : "查询供应商余额失败"
    return NextResponse.json({ error: message }, { status: 502, headers })
  }
}
