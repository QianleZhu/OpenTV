"use client"

// 即时浮层提示。原生 title 要等一两秒才弹,解释「按钮为什么是灰的」这种事等不了。
//
// **悬停区套在外层 span 上,不是挂在子元素上** —— disabled 的按钮在多数浏览器里
// 根本不触发 mouseenter/mouseleave(表单控件被禁用时鼠标事件被吞掉),
// 挂在按钮上等于没有。这也是原生 title 在 disabled 按钮上时有时无的原因。

import { useState, type ReactNode } from "react"
import { AnimatePresence, motion } from "motion/react"
import { cn } from "@/lib/utils"

export function Tooltip({
  content,
  children,
  side = "top",
  className,
}: {
  /// 空 / undefined 时不显示(调用方不用写条件包裹)
  content?: ReactNode
  children: ReactNode
  side?: "top" | "bottom"
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const show = open && !!content

  return (
    <span
      className={cn("relative inline-flex", className)}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      {children}
      <AnimatePresence>
        {show && (
          <motion.span
            // 无延迟:进场只做很短的淡入,不做位移,免得读的时候还在动
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.1 }}
            role="tooltip"
            className={cn(
              "pointer-events-none absolute right-0 z-50 w-max max-w-[240px] rounded-lg bg-ink px-2 py-1.5 text-[11px] leading-relaxed text-paper shadow-lg",
              side === "top" ? "bottom-full mb-1.5" : "top-full mt-1.5",
            )}
          >
            {content}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  )
}
