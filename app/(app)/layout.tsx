import type { ReactNode } from "react"
import { AppSidebar } from "@/components/app/app-sidebar"
import { AppTopbar } from "@/components/app/app-topbar"
import { AppMobileNav } from "@/components/app/app-mobile-nav"
import { ToastProvider } from "@/components/ui/toast"
import { requireSession } from "@/lib/require-session"

export default async function AppLayout({ children }: { children: ReactNode }) {
  await requireSession()

  return (
    <ToastProvider>
      <div className="flex min-h-screen bg-background">
        <AppSidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <AppTopbar />
          <main className="flex-1 px-5 pb-24 pt-6 sm:px-8 lg:pb-10">{children}</main>
          <AppMobileNav />
        </div>
      </div>
    </ToastProvider>
  )
}
