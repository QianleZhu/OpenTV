// 单条提示词覆盖:PUT 保存 / DELETE 恢复代码默认。改完**立即生效**(调用点每次现查)。
import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { isPlatformAdmin } from "@/lib/admin"
import { promptEntry } from "@/lib/prompts/registry"
import { resetPromptOverride, savePromptOverride } from "@/lib/prompts/store"

type Ctx = { params: Promise<{ key: string }> }

async function gate(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return { error: NextResponse.json({ error: "未登录" }, { status: 401 }) }
  if (!isPlatformAdmin(session.user.email)) {
    return { error: NextResponse.json({ error: "仅管理员可改" }, { status: 403 }) }
  }
  return { userId: session.user.id }
}

export async function PUT(request: NextRequest, { params }: Ctx) {
  const g = await gate(request)
  if ("error" in g) return g.error
  const { key } = await params
  if (!promptEntry(key)) return NextResponse.json({ error: `未注册的键:${key}` }, { status: 404 })

  const body = (await request.json().catch(() => null)) as { body?: string } | null
  const text = body?.body
  if (typeof text !== "string" || !text.trim()) {
    return NextResponse.json({ error: "正文不能为空(想恢复默认用「恢复默认」)" }, { status: 400 })
  }
  await savePromptOverride(key, text, g.userId)
  return NextResponse.json({ ok: true })
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const g = await gate(request)
  if ("error" in g) return g.error
  const { key } = await params
  await resetPromptOverride(key)
  return NextResponse.json({ ok: true })
}
