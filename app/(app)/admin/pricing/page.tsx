import { listPricingStatuses } from "@/lib/pricing/store"
import { PricingManager } from "@/components/app/pricing-manager"

/// 积分定价管理页:代码默认值 + 运行时覆盖,改完立即生效(不用部署)。
/// 权限由 app/(app)/admin/layout.tsx 统一把关。
/// 这里比提示词更该卡死:改错一位小数就是全站白送或全站宰客。
export default async function PricingPage() {
  const pricing = await listPricingStatuses()
  return <PricingManager initial={pricing} />
}
