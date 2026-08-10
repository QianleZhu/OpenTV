"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { motion } from "motion/react"
import {
  LayoutGrid,
  Wallet,
  User,
  Settings,
  LifeBuoy,
  Compass,
  Wand2,
  Braces,
  Users,
  BookOpen,
  Coins,
  KeyRound,
} from "lucide-react"
import { useSession } from "@/lib/auth-client"
import { UserAvatar } from "@/components/auth/user-avatar"
import { BrandMark } from "@/components/brand-mark"
import { CreditsCard } from "@/components/app/credits-card"
import { OrgSwitcher } from "@/components/app/org-switcher"

const nav = [
  { href: "/workspace", label: "工作台", icon: LayoutGrid, hint: "你的所有创作" },
  { href: "/skills", label: "技巧库", icon: Wand2, hint: "Agent 的提示词手艺库(工作区共享)" },
  { href: "/knowledge", label: "资料库", icon: BookOpen, hint: "视听语言、布光、剪辑——给人读的手艺资料" },
  { href: "/market", label: "市场", icon: Compass, hint: "发现与 fork 别人的创作" },
  { href: "/billing", label: "积分与账单", icon: Wallet, hint: "用量、明细与充值" },
]

// 管理区。**只有 ADMIN_EMAILS 名单内的账号能看见**,普通用户连入口都没有。
// 判断由服务端做(见 app/(app)/layout.tsx 传下来的 isAdmin)——
// 客户端读不到 ADMIN_EMAILS,也不该由客户端说自己是不是管理员。
// 真正的权限在 /admin 的 layout 和各个 API 里,这里只是「要不要显示」。
const adminNav = [
  { href: "/admin/ai", label: "AI 服务", icon: KeyRound, hint: "平台密钥(全站一把,所有人的生成都用它)" },
  { href: "/admin/pricing", label: "定价", icon: Coins, hint: "积分定价与新用户赠送(改完即生效)" },
  { href: "/admin/prompts", label: "提示词", icon: Braces, hint: "系统提示词(平台级,改完即生效)" },
]

const accountNav = [
  { href: "/organization", label: "工作区", icon: Users, hint: "成员、角色与邀请链接" },
  { href: "/account", label: "个人资料", icon: User },
  { href: "/settings", label: "设置", icon: Settings },
]

export function AppSidebar({ isAdmin = false }: { isAdmin?: boolean }) {
  const pathname = usePathname()
  const { data: session } = useSession()
  const user = session?.user

  return (
    <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-border bg-sidebar lg:flex">
      {/* brand:真品牌标(V 字标,同源 public/icon.svg)。
          原来这里放的是 lucide 的 Sparkles —— 那是装饰图标,不是 Logo。
          **字标必须带壳**:裸着放会和以字母开头的字标连读成「V OpenTV」,
          壳就是那道分隔(横排才有这个问题;竖排叠放时裸标更利落) */}
      <Link href="/workspace" className="flex items-center gap-2.5 px-6 py-5">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-ink text-paper">
          <BrandMark className="h-[15px] w-[15px]" />
        </span>
        <span className="font-heading text-xl font-semibold tracking-tight text-ink">OpenTV</span>
      </Link>

      {/* 当前工作区:它决定下面看到的项目、技巧、素材,所以摆在导航之前 */}
      <OrgSwitcher />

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

        {isAdmin && (
          <>
            <p className="px-3 pb-1 pt-5 text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
              管理
            </p>
            {adminNav.map((item) => (
              <NavItem key={item.href} {...item} active={pathname.startsWith(item.href)} />
            ))}
          </>
        )}

        <p className="px-3 pb-1 pt-5 text-[11px] uppercase tracking-[0.2em] text-muted-foreground">账户</p>
        {accountNav.map((item) => (
          <NavItem key={item.href} {...item} active={pathname.startsWith(item.href)} />
        ))}

        <div className="mt-auto" />

        {/* 积分余额(我们自己的账,不再查供应商额度) */}
        <CreditsCard />

        <a
          href="https://vercel.com/help"
          className="mx-1 flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-ink"
        >
          <LifeBuoy className="h-4 w-4" />
          帮助与支持
        </a>
      </nav>

      {/* user */}
      <Link
        href="/account"
        className="flex items-center gap-3 border-t border-border px-4 py-3.5 transition-colors hover:bg-accent/50"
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
