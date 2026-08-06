// 系统提示词管理:列表(注册项 + 覆盖状态)。平台管理员专用(ADMIN_EMAILS)。
import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { isPlatformAdmin } from "@/lib/admin"
import { listPromptStatuses } from "@/lib/prompts/store"

export async function GET(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })
  if (!isPlatformAdmin(session.user.email)) {
    return NextResponse.json({ error: "提示词是平台级配置,仅管理员可改" }, { status: 403 })
  }
  return NextResponse.json({ prompts: await listPromptStatuses() })
}
