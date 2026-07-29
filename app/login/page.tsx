import type { Metadata } from "next"
import { AuthAside } from "@/components/auth/auth-aside"
import { AuthForm } from "@/components/auth/auth-form"
import { inviteRequired } from "@/lib/invite"

export const metadata: Metadata = {
  title: "登录 — OpenTV",
  description: "回到 OpenTV,继续把想法做成成片。",
}

export default function LoginPage() {
  return (
    <main className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <AuthAside />
      <div className="flex items-center justify-center px-6 py-16 sm:px-12 lg:px-16">
        {/* 表单内可切到「创建账号」页签，所以登录页也要带上门禁状态 */}
        <AuthForm defaultMode="login" inviteRequired={inviteRequired()} />
      </div>
    </main>
  )
}
