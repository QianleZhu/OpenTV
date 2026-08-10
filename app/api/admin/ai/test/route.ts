// 连通性测试(/admin/ai 用):拿「刚填的 key」或「已存的平台 key」发一次极小的文本请求。
// 为什么要发真请求:密钥格式对不代表有效(过期/额度耗尽/被禁用都只有调用时才知道)。
// 代价是几个 token,可以忽略 —— 也正因为它小,**这一次不计积分**(它是配置检查,不是生成)。

import { NextRequest, NextResponse } from "next/server"
import { runWithAiCredentials } from "@/lib/ai/credentials"
import { createEvolinkClient } from "@/lib/ai/evolink"
import { auth } from "@/lib/auth"
import { jsonError } from "@/lib/http"
import { isPlatformAdmin } from "@/lib/admin"
import { resolvePlatformCredentials } from "@/lib/credentials/platform"

export async function POST(request: NextRequest) {
  // 鉴权在这里**必须再判一次**:/admin 的 layout 只挡 UI,路由能直接 curl
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return jsonError("未登录", 401)
  if (!isPlatformAdmin(session.user.email)) return jsonError("没有权限", 403)

  const body = (await request.json().catch(() => null)) as
    | { apiKey?: string; baseUrl?: string; chatBaseUrl?: string; chatModel?: string }
    | null

  // 填了 key 就测这把新的(还没保存也能先验);没填就测库里已存的
  const typed = body?.apiKey?.trim()
  const credentials = typed
    ? {
        apiKey: typed,
        ...(body?.baseUrl?.trim() ? { baseUrl: body.baseUrl.trim() } : {}),
        ...(body?.chatBaseUrl?.trim() ? { chatBaseUrl: body.chatBaseUrl.trim() } : {}),
        ...(body?.chatModel?.trim() ? { chatModel: body.chatModel.trim() } : {}),
      }
    : await resolvePlatformCredentials()
  if (!credentials) return jsonError("还没有保存密钥,请先填写 API Key", 400)

  try {
    // 直接用这份凭证造客户端(不依赖请求上下文),问一句最短的话
    const client = createEvolinkClient(credentials)
    const reply = await runWithAiCredentials(credentials, () =>
      client.chatComplete({
        messages: [{ role: "user", content: "ping" }],
        ...(credentials.chatModel ? { model: credentials.chatModel } : {}),
      }),
    )
    return NextResponse.json(
      { ok: true, sample: reply.slice(0, 40) },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  } catch (e) {
    // 供应商的报错原样带回(常见:密钥无效 / 余额不足 / 模型无权限),用户据此自查
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "调用失败" },
      { status: 200, headers: { "Cache-Control": "private, no-store" } },
    )
  }
}
