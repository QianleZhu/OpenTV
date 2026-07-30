// 连通性测试:用「刚填的 key」或「已存的 key」发一次极小的文本请求,确认凭证真能用。
// 为什么要发真请求:密钥格式对不代表有效(过期/额度耗尽/被禁用都只有调用时才知道)。
// 代价是几个 token,可以忽略。

import { NextRequest, NextResponse } from "next/server"
import { resolveActiveOrganization } from "@/lib/active-org"
import { runWithAiCredentials } from "@/lib/ai/credentials"
import { createEvolinkClient } from "@/lib/ai/evolink"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { jsonError } from "@/lib/http"
import { isProviderName, resolveAiCredentials } from "@/lib/credentials/store"

export async function POST(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return jsonError("未登录", 401)
  const organizationId = await resolveActiveOrganization(
    { userId: session.user.id, activeOrganizationId: session.session.activeOrganizationId },
    prisma,
  )
  if (!organizationId) return jsonError("没有可用的工作区", 403)

  const body = (await request.json().catch(() => null)) as
    | { provider?: string; apiKey?: string; baseUrl?: string; chatBaseUrl?: string; chatModel?: string }
    | null
  if (!isProviderName(body?.provider)) return jsonError("未知的服务供应商", 400)

  // 填了 key 就测这把新的(还没保存也能先验);没填就测库里已存的
  const typed = body?.apiKey?.trim()
  const credentials = typed
    ? {
        apiKey: typed,
        ...(body?.baseUrl?.trim() ? { baseUrl: body.baseUrl.trim() } : {}),
        ...(body?.chatBaseUrl?.trim() ? { chatBaseUrl: body.chatBaseUrl.trim() } : {}),
        ...(body?.chatModel?.trim() ? { chatModel: body.chatModel.trim() } : {}),
      }
    : await resolveAiCredentials(organizationId, body.provider)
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
