import "server-only"

import type { NextRequest } from "next/server"
import { runWithAiCredentials } from "@/lib/ai/credentials"
import { runWithBilling } from "@/lib/credits/context"
import { jsonError } from "@/lib/http"
import { requireProjectAccess } from "@/lib/projects/access"
import { resolvePlatformCredentials } from "./platform"

// 项目 AI 路由校验访问权限，使用平台密钥调用供应商，并按操作者记录站内用量。
//
// 为什么是包装器,而不是「守卫函数里 enterWith 一下」:
// AsyncLocalStorage.enterWith 只影响【当前同步执行及其后续异步续接】。在一个被 await 的
// 辅助函数里调它,调用方 resume 时用的是自己的上下文,store 直接丢——踩过这个坑:
// 路由明明配了 key 还报「尚未配置」。包装器把 handler 整体放进 runWithAiCredentials,
// 作用域从头覆盖到尾(含 fire-and-forget 的后台生成任务),想漏都漏不掉。
//
// 另一个坑记在这:凭证要在【构造模型/客户端时】就取走,别等发请求时再取——流式回复的
// HTTP 请求可能在 handler 返回之后才发出。lib/ai/providers/evolink.ts 的 chatConfig() 如此。

type ProjectGate = Extract<Awaited<ReturnType<typeof requireProjectAccess>>, { ok: true }>

export type AiRouteArgs = {
  projectId: string
  organizationId: string
  session: ProjectGate["session"]
}

type ProjectRouteContext = { params: Promise<{ projectId: string }> }

/// 为整个项目请求建立 AI 凭证和记账作用域，覆盖流式回复和后台任务。
export function withProjectAi(
  handler: (request: NextRequest, args: AiRouteArgs) => Promise<Response>,
) {
  return async (request: NextRequest, context: ProjectRouteContext): Promise<Response> => {
    const { projectId } = await context.params
    const gate = await requireProjectAccess(request, projectId)
    if (!gate.ok) return gate.response

    const credentials = await resolvePlatformCredentials()
    if (!credentials) {
      return jsonError("平台还没有配置 AI 服务密钥,请联系管理员在「管理 → AI 服务」填写", 503)
    }
    // 平台密钥可否生成由供应商判定，个人钱包只用于调用后的结算。
    return runWithAiCredentials(credentials, () =>
      runWithBilling({ userId: gate.session.user.id, projectId }, () =>
        handler(request, { projectId, organizationId: gate.project.organizationId, session: gate.session }),
      ),
    )
  }
}
