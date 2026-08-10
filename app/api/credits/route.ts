// GET = 「我还剩多少积分」。
//
// ⚠️ 2026-08-10 起**不再查供应商的额度接口**。以前这里会去问 Evolink 的 /v1/credits,
// 然后前端要同时表达「供应商额度」和「我们的积分」两种钱 —— 单位不同、归属不同,
// 混在一起谁也说不清。现在三类调用(视频/图片/文本)全部走我们自己的积分,
// 余额就是 credit_account 里那一个整数,没有第二个数字要解释。
//
// 三种状态:
//   mode="credits"  走平台密钥 → 返回积分余额(绝大多数人)
//   mode="own-key"  绑了自己的密钥 → 烧他自己账户的额度,我们不计积分,也不显示余额
//                   (要看额度请去供应商控制台 —— 那是他的账,不是我们的)
//   configured=false 两条路都不通 → 前端提示去「设置 → AI 服务」
//
// 不缓存:余额是**秒级敏感**的(刚生成完就想看到少了多少)。以前那 60 秒缓存是为了
// 少打供应商接口,现在读的是自己的库,一次主键查询,没有缓存的必要。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { jsonError } from "@/lib/http"
import { platformKeyAvailable } from "@/lib/credentials/store"
import { resolveAiCredentials } from "@/lib/credentials/store"
import { getBalance } from "@/lib/credits/store"

export const runtime = "nodejs"

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } }

export async function GET(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return jsonError("未登录", 401)

  const own = await resolveAiCredentials(session.user.id)
  if (own) {
    return NextResponse.json({ configured: true, mode: "own-key" }, NO_STORE)
  }
  if (!platformKeyAvailable()) {
    return NextResponse.json({ configured: false, mode: "none" }, NO_STORE)
  }
  return NextResponse.json(
    { configured: true, mode: "credits", balance: await getBalance(session.user.id) },
    NO_STORE,
  )
}
