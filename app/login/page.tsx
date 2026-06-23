import type { Metadata } from "next"
import { AuthAside } from "@/components/auth/auth-aside"
import { AuthForm } from "@/components/auth/auth-form"

export const metadata: Metadata = {
  title: "登录 — Inspira",
  description: "回到 Inspira,继续你的灵感脉络。",
}

export default function LoginPage() {
  return (
    <main className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <AuthAside />
      <div className="flex items-center justify-center px-6 py-16 sm:px-12 lg:px-16">
        <AuthForm defaultMode="login" />
      </div>
    </main>
  )
}
