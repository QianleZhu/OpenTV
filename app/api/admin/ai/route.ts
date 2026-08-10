// 平台 AI 密钥的读写(/admin/ai 用)。**全站一把**,只有管理员能动。
//   GET    → 配置状态(只回掩码,永不返回明文 key)
//   PUT    {apiKey?, baseUrl?, chatBaseUrl?, chatModel?} → 保存;不传 apiKey 时只改可选项
//   DELETE → 删除(删掉之后全站都不能生成,所以前端要二次确认)
//
// ⚠️ 鉴权在这里**必须再判一次**:/admin 的 layout 只挡 UI,路由是能直接 curl 的。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { isPlatformAdmin } from "@/lib/admin"
import { jsonError } from "@/lib/http"
import {
  deletePlatformCredential,
  getPlatformCredentialView,
  importLegacyKey,
  legacyKeyInfo,
  savePlatformCredential,
  updatePlatformOptions,
} from "@/lib/credentials/platform"

export const runtime = "nodejs"

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } }

async function requireAdmin(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return { ok: false as const, response: jsonError("未登录", 401) }
  if (!isPlatformAdmin(session.user.email)) {
    return { ok: false as const, response: jsonError("没有权限", 403) }
  }
  return { ok: true as const, userId: session.user.id }
}

export async function GET(request: NextRequest) {
  const gate = await requireAdmin(request)
  if (!gate.ok) return gate.response
  const [view, legacy] = await Promise.all([getPlatformCredentialView(), legacyKeyInfo()])
  return NextResponse.json({ ...view, legacy }, NO_STORE)
}

/// POST = 从停用的个人密钥导入(见 lib/credentials/platform.ts 的说明:
/// 明文我们自己也看不到,不给这个入口的话刚升级完全站都生成不了)
export async function POST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if (!gate.ok) return gate.response
  if (!(await importLegacyKey(gate.userId))) {
    return jsonError("没有可导入的旧密钥", 404)
  }
  const [view, legacy] = await Promise.all([getPlatformCredentialView(), legacyKeyInfo()])
  return NextResponse.json({ ...view, legacy }, NO_STORE)
}

export async function PUT(request: NextRequest) {
  const gate = await requireAdmin(request)
  if (!gate.ok) return gate.response

  const body = (await request.json().catch(() => null)) as
    | { apiKey?: unknown; baseUrl?: unknown; chatBaseUrl?: unknown; chatModel?: unknown }
    | null
  const str = (v: unknown) => (typeof v === "string" ? v : undefined)
  const options = {
    baseUrl: str(body?.baseUrl),
    chatBaseUrl: str(body?.chatBaseUrl),
    chatModel: str(body?.chatModel),
  }
  const apiKey = str(body?.apiKey)?.trim()

  try {
    // 没传 key 就只改可选项 —— 页面上密钥框显示的是掩码,不该因为「没重填」就把 key 清掉
    if (apiKey) {
      await savePlatformCredential({ apiKey, ...options }, gate.userId)
    } else {
      await updatePlatformOptions(options, gate.userId)
    }
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : "保存失败", 400)
  }
  return NextResponse.json(await getPlatformCredentialView(), NO_STORE)
}

export async function DELETE(request: NextRequest) {
  const gate = await requireAdmin(request)
  if (!gate.ok) return gate.response
  await deletePlatformCredential()
  return NextResponse.json(await getPlatformCredentialView(), NO_STORE)
}
