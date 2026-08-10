// GET = 「我还能花多少」。**两种世界,返回两种形状**(2026-08-10 加积分之后):
//
//   mode="own-key"  绑了自己的密钥 → 查供应商额度,烧他自己的钱,我们不收积分
//   mode="credits"  没绑 → 走平台密钥 → 返回**我们的积分余额**
//   mode="none"     两条路都不通 → 前端提示去「设置 → AI 服务」填
//
// 别把两者糊成一个数字:一个是供应商额度、一个是我们的积分,单位和归属都不同。
//
// 密钥是私人的,所以额度也是私人的:同一个工作区里的两个人各看各的,
// 谁跑生成烧谁的额度。
//
// 为什么不用 withProjectAi:那个包装器是**项目级**的(要 projectId 做访问控制),而额度
// 跟项目无关——侧边栏在任何页面都要显示,身边没有项目。所以自己走
// 会话 → 本人凭证 → runWithAiCredentials 这条路。
//
// 缓存 60 秒:侧边栏跟着每个页面渲染,不缓存的话每次翻页都打一次供应商。额度不是秒级敏感数据,
// 一分钟的滞后没人在意;但**用完立刻想看到变化**的场景存在,所以别缓太久。
// 缓存键带用户 ID + 密钥指纹:换了 key 立刻失效,也不会把别人的额度糊在脸上。

import { NextRequest, NextResponse } from "next/server"
import { createHash } from "node:crypto"
import { auth } from "@/lib/auth"
import { jsonError } from "@/lib/http"
import { resolveAiCredentials } from "@/lib/credentials/store"
import { runWithAiCredentials } from "@/lib/ai/credentials"
import { getConfiguredProvider } from "@/lib/ai/providers/registry"
import { platformKeyAvailable } from "@/lib/credentials/store"
import { getBalance } from "@/lib/credits/store"
import { redis } from "@/lib/redis"

export const runtime = "nodejs"

const CACHE_TTL_SECONDS = 60
const NO_STORE = { headers: { "Cache-Control": "private, no-store" } }

export async function GET(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return jsonError("未登录", 401)

  const credentials = await resolveAiCredentials(session.user.id)
  if (!credentials) {
    // 没绑自己的密钥:有平台密钥就走积分,没有就是「两条路都不通」。
    // 都不是错误,是正常状态 —— 前端据此给不同提示,而不是显示 0 或假数字
    if (platformKeyAvailable()) {
      return NextResponse.json(
        { configured: true, mode: "credits", balance: await getBalance(session.user.id) },
        NO_STORE,
      )
    }
    return NextResponse.json({ configured: false, mode: "none" }, NO_STORE)
  }

  const fingerprint = createHash("sha256").update(credentials.apiKey).digest("hex").slice(0, 12)
  const cacheKey = `credits:${session.user.id}:${fingerprint}`
  try {
    const cached = await redis.get(cacheKey)
    if (cached) {
      return NextResponse.json(
        { configured: true, mode: "own-key", cached: true, ...JSON.parse(cached) },
        NO_STORE,
      )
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
    return NextResponse.json({ configured: true, mode: "own-key", cached: false, ...payload }, NO_STORE)
  } catch (e) {
    console.error("[credits] 查询失败", e)
    // 查不到就说查不到。侧边栏会显示「额度获取失败」而不是一个编出来的数字
    return NextResponse.json(
      { configured: true, mode: "own-key", error: e instanceof Error ? e.message : "额度查询失败" },
      { status: 502, ...NO_STORE },
    )
  }
}
