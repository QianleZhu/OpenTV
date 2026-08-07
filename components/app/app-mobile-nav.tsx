"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { LayoutGrid, Wallet, User, Settings, Users } from "lucide-react"

const items = [
  { href: "/workspace", label: "工作台", icon: LayoutGrid },
  { href: "/organization", label: "工作区", icon: Users },
  { href: "/billing", label: "账单", icon: Wallet },
  { href: "/account", label: "我的", icon: User },
  { href: "/settings", label: "设置", icon: Settings },
]

export function AppMobileNav() {
  const pathname = usePathname()
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-border bg-background/95 backdrop-blur-md lg:hidden">
      {items.map(({ href, label, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(href)
        return (
          <Link
            key={href}
            href={href}
            className={`flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] ${
              active ? "text-vermilion" : "text-muted-foreground"
            }`}
          >
            <Icon className="h-5 w-5" />
            {label}
          </Link>
        )
      })}
    </nav>
  )
}
