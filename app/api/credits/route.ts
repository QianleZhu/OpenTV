// GET = 当前工作区的 AI 服务额度(真实查供应商,不是 mock)。
//
// 为什么不用 withProjectAi:那个包装器是**项目级**的(要 projectId 做访问控制),而额度是
// **组织级**资源——侧边栏在任何页面都要显示,身边没有项目。所以自己走
// 会话 → 活跃组织 → 组织凭证 → runWithAiCredentials 这条路。
//
// 缓存 60 秒:侧边栏跟着每个页面渲染,不缓存的话每次翻页都打一次供应商。额度不是秒级敏感数据,
// 一分钟的滞后没人在意;但**用完立刻想看到变化**的场景存在,所以别缓太久。
// 缓存键带组织 ID + 密钥指纹:换了 key 立刻失效,不会拿别人的额度糊在脸上。

import { NextRequest, NextResponse } from "next/server"
import { createHash } from "node:crypto"
import { resolveActiveOrganization } from "@/lib/active-org"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { jsonError } from "@/lib/http"
import { resolveAiCredentials } from "@/lib/credentials/store"
import { runWithAiCredentials } from "@/lib/ai/credentials"
import { getConfiguredProvider } from "@/lib/ai/providers/registry"
import { redis } from "@/lib/redis"

export const runtime = "nodejs"

const CACHE_TTL_SECONDS = 60
const NO_STORE = { headers: { "Cache-Control": "private, no-store" } }

export async function GET(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return jsonError("未登录", 401)
  const organizationId = await resolveActiveOrganization(
    { userId: session.user.id, activeOrganizationId: session.session.activeOrganizationId },
    prisma,
  )
  if (!organizationId) return jsonError("没有可用的工作区", 403)

  const credentials = await resolveAiCredentials(organizationId)
  // 没配密钥不是错误,是一种正常状态:前端据此提示「去设置里填」,而不是显示 0 或假数字
  if (!credentials) {
    return NextResponse.json({ configured: false }, NO_STORE)
  }

  const fingerprint = createHash("sha256").update(credentials.apiKey).digest("hex").slice(0, 12)
  const cacheKey = `credits:${organizationId}:${fingerprint}`
  try {
    const cached = await redis.get(cacheKey)
    if (cached) {
      return NextResponse.json({ configured: true, cached: true, ...JSON.parse(cached) }, NO_STORE)
    }
  } catch {
    /* 缓存读失败不影响主流程,继续真查 */
  }

  try {
    const credits = await runWithAiCredentials(credentials, async () => {
      const provider = getConfiguredProvider()
      if (!provider) throw new Error("AI 服务未配置")
      return provider.gateway().getCredits()
    })
    const payload = { credits }
    try {
      await redis.set(cacheKey, JSON.stringify(payload), "EX", CACHE_TTL_SECONDS)
    } catch {
      /* 缓存写失败无所谓 */
    }
    return NextResponse.json({ configured: true, cached: false, ...payload }, NO_STORE)
  } catch (e) {
    console.error("[credits] 查询失败", e)
    // 查不到就说查不到。侧边栏会显示「额度获取失败」而不是一个编出来的数字
    return NextResponse.json(
      { configured: true, error: e instanceof Error ? e.message : "额度查询失败" },
      { status: 502, ...NO_STORE },
    )
  }
}
