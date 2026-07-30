import "server-only"

import type { NextRequest } from "next/server"
import { runWithAiCredentials } from "@/lib/ai/credentials"
import { jsonError } from "@/lib/http"
import { requireProjectAccess } from "@/lib/projects/access"
import { resolveAiCredentials } from "./store"

// 会调 AI 的项目级路由,统一用这个包一层:项目权限 + 该组织的服务密钥 + 凭证作用域。
//
//   export const POST = withProjectAi(async (request, { projectId, session }) => {
//     ...原来的逻辑;里面所有 AI 调用自动用这个组织的 key,不用传参...
//   })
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
  session: ProjectGate["session"]
}

type ProjectRouteContext = { params: Promise<{ projectId: string }> }

export function withProjectAi(
  handler: (request: NextRequest, args: AiRouteArgs) => Promise<Response>,
) {
  return async (request: NextRequest, context: ProjectRouteContext): Promise<Response> => {
    const { projectId } = await context.params
    const gate = await requireProjectAccess(request, projectId)
    if (!gate.ok) return gate.response

    const credentials = await resolveAiCredentials(gate.project.organizationId)
    if (!credentials) {
      return jsonError(
        "尚未配置 AI 服务密钥,请到「设置 → AI 服务」填写你的 Evolink API Key",
        400,
      )
    }
    return runWithAiCredentials(credentials, () =>
      handler(request, { projectId, session: gate.session }),
    )
  }
}
