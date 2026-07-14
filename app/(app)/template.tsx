import type { ReactNode } from "react"
import { PageTransition } from "@/components/app/page-transition"

// 应用外壳(工作台/市场/账单/账户/设置)的路由切换动效:淡入 + 微上浮。
export default function AppTemplate({ children }: { children: ReactNode }) {
  return <PageTransition>{children}</PageTransition>
}
