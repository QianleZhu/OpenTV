"use client"

// OpenTV 顶部导航:浅色、和 app 内部一致(白底细边框、黑色主按钮、单一蓝点)。
import Link from "next/link"
import { useEffect, useState } from "react"
import { motion } from "motion/react"
import { useSession } from "@/lib/auth-client"

export function SiteNav() {
  // 已登录就别再让人走一遍登录页:直接给「进入工作台」。
  // 客户端取会话(而不是让落地页变成每次请求都 SSR),未知态先按游客渲染。
  const { data: session, isPending } = useSession()
  const loggedIn = !isPending && !!session?.user
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24)
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [])

  return (
    <header className="fixed inset-x-0 top-0 z-50">
      <motion.nav
        initial={{ y: -16, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
        className={`flex items-center justify-between border-b px-6 py-4 transition-colors sm:px-10 ${
          scrolled ? "border-border bg-background/85 backdrop-blur-md" : "border-transparent bg-transparent"
        }`}
      >
        <Link href="/" className="flex items-center gap-2.5">
          <span className="relative flex h-4 w-4 items-center justify-center">
            <span className="absolute inset-0 rounded-full border border-vermilion" />
            <span className="h-1.5 w-1.5 rounded-full bg-vermilion" />
          </span>
          <span className="text-base font-semibold tracking-tight text-ink">OpenTV</span>
        </Link>

        <div className="flex items-center gap-6 text-sm">
          {loggedIn ? (
            <Link
              href="/workspace"
              className="rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper transition-transform hover:-translate-y-0.5"
            >
              进入工作台
            </Link>
          ) : (
            <>
              <Link href="/login" className="hidden text-foreground/70 transition-colors hover:text-ink sm:inline">
                登录
              </Link>
              <Link
                href="/register"
                className="rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper transition-transform hover:-translate-y-0.5"
              >
                开始创作
              </Link>
            </>
          )}
        </div>
      </motion.nav>
    </header>
  )
}
