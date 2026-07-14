"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { Bell, Search, Plus } from "lucide-react"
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
  const title = titles[pathname] ?? "Inspira"
  const { data: session } = useSession()
  const user = session?.user

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-4 border-b border-border bg-background/85 px-5 backdrop-blur-md sm:px-8">
      {/* mobile brand */}
      <Link href="/workspace" className="font-heading text-lg font-semibold tracking-tight text-ink lg:hidden">
        Inspira
      </Link>

      <h1 className="hidden font-heading text-lg font-semibold tracking-tight text-ink lg:block">{title}</h1>

      {/* search */}
      <div className="ml-auto hidden items-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2 text-sm text-muted-foreground shadow-sm transition-colors focus-within:border-foreground/20 sm:flex">
        <Search className="h-4 w-4" />
        <input
          placeholder="搜索项目、灵感…"
          className="w-40 bg-transparent outline-none placeholder:text-muted-foreground/70"
        />
      </div>

      <Link
        href="/workspace?new=1"
        className="inline-flex items-center gap-1.5 rounded-lg bg-ink px-4 py-2 text-sm font-medium text-paper shadow-sm transition-opacity hover:opacity-90"
      >
        <Plus className="h-4 w-4" />
        <span className="hidden sm:inline">新建项目</span>
      </Link>

      <button
        aria-label="通知"
        className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-ink shadow-sm transition-colors hover:border-foreground/20"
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
