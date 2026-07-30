"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { Bell } from "lucide-react"
import { useSession } from "@/lib/auth-client"
import { UserAvatar } from "@/components/auth/user-avatar"

const titles: Record<string, string> = {
  "/workspace": "工作台",
  "/billing": "积分与账单",
  "/account": "个人资料",
  "/settings": "设置",
}

export function AppTopbar() {
  const pathname = usePathname()
  const title = titles[pathname] ?? "OpenTV"
  const { data: session } = useSession()
  const user = session?.user

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-4 border-b border-border bg-background/85 px-5 backdrop-blur-md sm:px-8">
      {/* mobile brand */}
      <Link href="/workspace" className="font-heading text-lg font-semibold tracking-tight text-ink lg:hidden">
        OpenTV
      </Link>

      <h1 className="hidden font-heading text-lg font-semibold tracking-tight text-ink lg:block">{title}</h1>

      {/* 搜索与「新建项目」先撤掉:搜索还没有可搜的东西,新建在工作台各模块里就有入口。
          等主页面重新设计时再决定放什么 */}
      <button
        aria-label="通知"
        className="ml-auto relative flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-ink shadow-sm transition-colors hover:border-foreground/20"
      >
        <Bell className="h-[18px] w-[18px]" />
        <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-vermilion" />
      </button>

      <Link href="/account" className="lg:hidden">
        <UserAvatar
          src={user?.image}
          alt={user?.name || "用户"}
          width={36}
          height={36}
          className="h-9 w-9 rounded-full object-cover"
        />
      </Link>
    </header>
  )
}
