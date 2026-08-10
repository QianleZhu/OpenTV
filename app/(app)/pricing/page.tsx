import { requireSession } from "@/lib/require-session"
import { isPlatformAdmin } from "@/lib/admin"
import { listPricingStatuses } from "@/lib/pricing/store"
import { PricingManager } from "@/components/app/pricing-manager"

/// 积分定价管理页:代码默认值 + 运行时覆盖,改完立即生效(不用部署)。
/// 和 /prompts 同一套路、同一道闸 —— 平台级配置,只有 ADMIN_EMAILS 名单内的账号能改。
/// 这里比提示词更该卡死:改错一位小数就是全站白送或全站宰客。
export default async function PricingPage() {
  const session = await requireSession()

  if (!isPlatformAdmin(session.user.email)) {
    return (
      <div className="mx-auto max-w-lg py-24 text-center">
        <h1 className="font-heading text-xl font-semibold tracking-tight text-ink">积分定价</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          这是平台级配置(改一处影响所有人的账单),仅管理员可见。
          需要权限的话,让管理员把你的邮箱加进 <code className="rounded bg-accent px-1">ADMIN_EMAILS</code>。
        </p>
      </div>
    )
  }

  const pricing = await listPricingStatuses()
  return <PricingManager initial={pricing} />
}
