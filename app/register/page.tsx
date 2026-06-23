import type { Metadata } from "next"
import { AuthAside } from "@/components/auth/auth-aside"
import { AuthForm } from "@/components/auth/auth-form"

export const metadata: Metadata = {
  title: "创建脉络 — Inspira",
  description: "进入 Inspira,与策划 Agent 共创你的灵感脉络。",
}

export default function RegisterPage() {
  return (
    <main className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <AuthAside />
      <div className="flex items-center justify-center px-6 py-16 sm:px-12 lg:px-16">
        <AuthForm defaultMode="register" />
      </div>
    </main>
  )
}
