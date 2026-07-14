"use client"

import { motion } from "motion/react"
import type { ReactNode } from "react"

// 路由切换的进入动效。App Router 的 template.tsx 每次导航都会重挂载,借此做「淡入」。
// v0 的页面切换观感:克制、快——轻微淡入 +（可选）微上浮。重内容(如工作流画布、对话)
// 传 lift={false} 只淡入不位移,并用 className 撑起 flex 高度链,避免破坏画布/滚动布局。
export function PageTransition({
  children,
  className,
  lift = true,
}: {
  children: ReactNode
  className?: string
  lift?: boolean
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: lift ? 12 : 0 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  )
}
