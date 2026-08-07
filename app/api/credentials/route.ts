// **个人** AI 服务密钥的读写(设置页用)。密钥不随工作区共享 —— 加入别人的工作区
// 共享的是资产(项目、技巧库、素材),不是花钱的能力。
//   GET     → 各供应商的配置状态(只回掩码,永不返回明文 key)
//   PUT     {provider, apiKey, baseUrl?, chatBaseUrl?, chatModel?} → 保存/覆盖
//   DELETE  ?provider=evolink → 删除
// 密钥落库前加密(lib/crypto/secret.ts);明文只在「用户提交」和「调用 AI 前解密」两个瞬间存在。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { jsonError } from "@/lib/http"
import {
  deleteProviderCredential,
  isProviderName,
  listProviderCredentials,
  saveProviderCredential,
  updateProviderOptions,
} from "@/lib/credentials/store"

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } }

/// 密钥是私人资源,边界就是「谁登录的」—— 不需要工作区,也不该看工作区:
/// 切换工作区不会换掉自己的密钥
async function requireUser(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return { ok: false as const, response: jsonError("未登录", 401) }
  return { ok: true as const, userId: session.user.id }
}

export async function GET(request: NextRequest) {
  const gate = await requireUser(request)
  if (!gate.ok) return gate.response
  const credentials = await listProviderCredentials(gate.userId)
  return NextResponse.json({ credentials }, NO_STORE)
}

export async function PUT(request: NextRequest) {
  const gate = await requireUser(request)
  if (!gate.ok) return gate.response

  const body = (await request.json().catch(() => null)) as
    | {
        provider?: string
        apiKey?: string
        baseUrl?: string
        chatBaseUrl?: string
        chatModel?: string
      }
    | null
  if (!isProviderName(body?.provider)) return jsonError("未知的服务供应商", 400)
  const apiKey = body?.apiKey?.trim() ?? ""

  // 留空 = 只改可选项、保留已存的密钥(页面上就是这么写的)。没有旧密钥则必须填
  if (!apiKey) {
    const updated = await updateProviderOptions(gate.userId, body.provider, {
      baseUrl: body?.baseUrl,
      chatBaseUrl: body?.chatBaseUrl,
      chatModel: body?.chatModel,
    })
    if (!updated) return jsonError("请填写 API Key", 400)
    return NextResponse.json({ credential: updated }, NO_STORE)
  }
  if (apiKey.length < 8) return jsonError("这个 API Key 看起来不完整", 400)

  const credential = await saveProviderCredential(gate.userId, body.provider, {
    apiKey,
    baseUrl: body?.baseUrl,
    chatBaseUrl: body?.chatBaseUrl,
    chatModel: body?.chatModel,
  })
  return NextResponse.json({ credential }, NO_STORE)
}

export async function DELETE(request: NextRequest) {
  const gate = await requireUser(request)
  if (!gate.ok) return gate.response
  const provider = request.nextUrl.searchParams.get("provider")
  if (!isProviderName(provider)) return jsonError("未知的服务供应商", 400)
  await deleteProviderCredential(gate.userId, provider)
  return NextResponse.json({ ok: true }, NO_STORE)
}
