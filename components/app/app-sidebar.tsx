"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { motion } from "motion/react"
import {
  LayoutGrid,
  Sparkles,
  Wallet,
  User,
  Settings,
  LifeBuoy,
  ChevronRight,
  Compass,
  Wand2,
  LogOut,
} from "lucide-react"
import { CREDIT_ACCOUNT } from "@/lib/mock/app-data"
import { signOut, useSession } from "@/lib/auth-client"
import { UserAvatar } from "@/components/auth/user-avatar"

const nav = [
  { href: "/workspace", label: "工作台", icon: LayoutGrid, hint: "你的所有创作" },
  { href: "/skills", label: "技巧库", icon: Wand2, hint: "Agent 的提示词手艺库(工作区共享)" },
  { href: "/market", label: "市场", icon: Compass, hint: "发现与 fork 别人的创作" },
  { href: "/billing", label: "积分与账单", icon: Wallet, hint: "用量与充值" },
]

const accountNav = [
  { href: "/account", label: "个人资料", icon: User },
  { href: "/settings", label: "设置", icon: Settings },
]

export function AppSidebar() {
  const router = useRouter()
  const pathname = usePathname()
  const { data: session } = useSession()
  const user = session?.user
  const pct = Math.round((CREDIT_ACCOUNT.monthlyUsed / CREDIT_ACCOUNT.monthlyGranted) * 100)

  return (
    <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-border bg-sidebar lg:flex">
      {/* brand */}
      <Link href="/workspace" className="flex items-center gap-2.5 px-6 py-5">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-ink text-paper">
          <Sparkles className="h-4 w-4" />
        </span>
        <span className="font-heading text-xl font-semibold tracking-tight text-ink">OpenTV</span>
      </Link>

      {/* main nav */}
      <nav className="flex flex-1 flex-col gap-1 px-3 py-2">
        <p className="px-3 pb-1 pt-3 text-[11px] uppercase tracking-[0.2em] text-muted-foreground">创作</p>
        {nav.map((item) => (
          <NavItem
            key={item.href}
            {...item}
            active={item.href === "/workspace" ? pathname === item.href : pathname.startsWith(item.href)}
          />
        ))}

        <p className="px-3 pb-1 pt-5 text-[11px] uppercase tracking-[0.2em] text-muted-foreground">账户</p>
        {accountNav.map((item) => (
          <NavItem key={item.href} {...item} active={pathname.startsWith(item.href)} />
        ))}

        <div className="mt-auto" />

        {/* credits widget */}
        <Link
          href="/billing"
          className="group mx-1 mb-2 rounded-xl border border-border bg-card p-3.5 shadow-sm transition-colors hover:border-foreground/20"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">本月积分</span>
            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </div>
          <p className="mt-1 font-heading text-2xl font-semibold text-ink tabular-nums">
            {CREDIT_ACCOUNT.balance.toLocaleString()}
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-vermilion" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            已用 {pct}% · 还剩 {(CREDIT_ACCOUNT.monthlyGranted - CREDIT_ACCOUNT.monthlyUsed).toLocaleString()}
          </p>
        </Link>

        <a
          href="https://vercel.com/help"
          className="mx-1 flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-ink"
        >
          <LifeBuoy className="h-4 w-4" />
          帮助与支持
        </a>
      </nav>

      {/* user */}
      <div className="flex items-center gap-1 border-t border-border pr-2">
      <Link
        href="/account"
        className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3.5 transition-colors hover:bg-accent/50"
      >
        <UserAvatar
          src={user?.image}
          alt={user?.name || "用户"}
          width={36}
          height={36}
          className="h-9 w-9 rounded-full object-cover"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-ink">
            {user?.name || user?.email?.split("@")[0] || "我的账户"}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {user?.email || "—"}
          </p>
        </div>
      </Link>
      {/* 退出登录:账户页里也有一颗,这里放一份是因为侧边栏才是人下意识找它的地方 */}
      <button
        onClick={() => void signOut({ fetchOptions: { onSuccess: () => router.push("/") } })}
        title="退出登录"
        aria-label="退出登录"
        className="shrink-0 rounded-lg border border-destructive/25 bg-destructive/[0.07] p-2 text-destructive transition-colors hover:border-destructive/40 hover:bg-destructive/15"
      >
        <LogOut className="h-[18px] w-[18px]" />
      </button>
      </div>
    </aside>
  )
}

function NavItem({
  href,
  label,
  icon: Icon,
  hint,
  active,
}: {
  href: string
  label: string
  icon: React.ComponentType<{ className?: string }>
  hint?: string
  active: boolean
}) {
  return (
    <Link
      href={href}
      title={hint}
      className={`group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors ${
        active ? "text-ink" : "text-muted-foreground hover:text-ink"
      }`}
    >
      {active && (
        <motion.span
          layoutId="sidebar-active"
          className="absolute inset-0 rounded-lg bg-accent"
          transition={{ type: "spring", stiffness: 400, damping: 32 }}
        />
      )}
      <Icon className="relative z-10 h-[18px] w-[18px]" />
      <span className="relative z-10 flex-1 font-medium">{label}</span>
      {active && <span className="relative z-10 h-1.5 w-1.5 rounded-full bg-vermilion" />}
    </Link>
  )
}
