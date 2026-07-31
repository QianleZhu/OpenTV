import { requireSession } from "@/lib/require-session"
import { RemotionPreview } from "@/components/dev/remotion-preview"

/// Remotion 概念演示页(/dev/remotion)——开发自用,不是产品功能。
/// 放在 (app) 下沿用登录态与侧边栏;要求登录只是为了别把它挂在公开路径上。
/// 生产管线 §10 第 2 步要做的「Player 控制台」是它的正式版本,这里先验证 Player 能在
/// 本项目的 Next 环境里跑起来(结论:能,前提是 ssr: false,见 remotion-stage.tsx)。
export default async function RemotionDevPage() {
  await requireSession()
  return <RemotionPreview />
}
