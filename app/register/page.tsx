import type { Metadata } from "next"
import { AuthAside } from "@/components/auth/auth-aside"
import { AuthForm } from "@/components/auth/auth-form"

export const metadata: Metadata = {
  title: "开始创作 — OpenTV",
  description: "进入 OpenTV:一块画布、一个 Agent、一套工作流,把想法做成一整季短片。",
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
