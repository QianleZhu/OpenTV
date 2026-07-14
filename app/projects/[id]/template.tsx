import type { ReactNode } from "react"
import { PageTransition } from "@/components/app/page-transition"

// 项目内 tab 切换(概览/对话/工作流/素材库…)的动效:保留 flex 高度链
// (工作流画布 absolute inset-0、对话 h-screen 都依赖 flex-1),故只淡入、不位移。
export default function ProjectTemplate({ children }: { children: ReactNode }) {
  return (
    <PageTransition className="flex min-h-0 flex-1 flex-col" lift={false}>
      {children}
    </PageTransition>
  )
}
