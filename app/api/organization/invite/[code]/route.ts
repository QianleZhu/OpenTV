// 邀请链接的公开面。
//   GET  → 查看这条邀请(**不需要登录**)。只回组织名、邀请人名、角色与是否可用,
//          不泄露成员列表、项目、密钥等任何工作区内容 —— 链接可能被转发到任何地方。
//   POST → 接受邀请(**必须登录**)。未登录返回 401,前端据此跳登录页并带 redirect 回来。
//
// 注意:这条链接只把人加进组织,**不放开注册门禁**。没有账号的人要先按
// INVITE_CODES 的规矩注册(见 lib/invite.ts)——生成能力花的是真钱。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { jsonError } from "@/lib/http"
import { peekInviteLink, redeemInviteLink } from "@/lib/organization/invite-links"

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } }

export async function GET(_request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const invite = await peekInviteLink(code)
  if (!invite) return jsonError("邀请链接不存在", 404)
  return NextResponse.json({ invite }, NO_STORE)
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const session = await auth.api.getSession({ headers: request.headers })
  // 401 是给前端的信号:跳登录页,带上 redirect 回到这条邀请
  if (!session) return jsonError("请先登录", 401)

  const result = await redeemInviteLink(code, session.user.id)
  if (!result.ok) return jsonError(result.error, 400)

  // 加入后把活跃组织切过去:否则用户回到工作区还停在原来的个人组织,
  // 会以为「加进来了但什么都没看到」。切换失败不影响加入本身。
  try {
    await auth.api.setActiveOrganization({
      headers: request.headers,
      body: { organizationId: result.organizationId },
    })
  } catch {
    /* 切换失败:用户可在组织切换器里手动选 */
  }

  return NextResponse.json(
    {
      ok: true,
      organizationId: result.organizationId,
      organizationName: result.organizationName,
      alreadyMember: result.alreadyMember,
    },
    NO_STORE,
  )
}
