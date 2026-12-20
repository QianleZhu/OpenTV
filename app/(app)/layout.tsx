import type { ReactNode } from "react"
import { AppSidebar } from "@/components/app/app-sidebar"
import { AppTopbar } from "@/components/app/app-topbar"
import { AppMobileNav } from "@/components/app/app-mobile-nav"
import { requireSession } from "@/lib/require-session"
import { isPlatformAdmin } from "@/lib/admin"

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await requireSession()
  // 两处导航只接收展示字段，服务端渲染和客户端水合使用同一份数据。
  const { name, email, image } = session.user
  const user = { name, email, image }

  // 管理入口显不显示,由**服务端**判 —— 客户端读不到 ADMIN_EMAILS,
  // 也不该由客户端自称管理员。真权限在 /admin/layout 和各 API 里各判一次
  const isAdmin = isPlatformAdmin(session.user.email)

  return (
    <div className="flex min-h-screen bg-background">
      <AppSidebar user={user} isAdmin={isAdmin} />
      <div className="flex min-w-0 flex-1 flex-col">
        <AppTopbar user={user} />
        <main className="flex-1 px-5 pb-24 pt-6 sm:px-8 lg:pb-10">{children}</main>
        <AppMobileNav />
      </div>
    </div>
  )
}
