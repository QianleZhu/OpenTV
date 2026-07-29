import type { Metadata } from "next"
import { AuthAside } from "@/components/auth/auth-aside"
import { AuthForm } from "@/components/auth/auth-form"
import { inviteRequired } from "@/lib/invite"

export const metadata: Metadata = {
  title: "开始创作 — OpenTV",
  description: "进入 OpenTV:一块画布、一个 Agent、一套工作流,把想法做成一整季短片。",
}

export default function RegisterPage() {
  return (
    <main className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <AuthAside />
      <div className="flex items-center justify-center px-6 py-16 sm:px-12 lg:px-16">
        {/* 这页是静态预渲染，inviteRequired() 在构建时求值；生产构建下它恒为 true，
            所以不会出现「线上要码但表单没有输入框」的错位（真正的校验在服务端钩子）。 */}
        <AuthForm defaultMode="register" inviteRequired={inviteRequired()} />
      </div>
    </main>
  )
}
