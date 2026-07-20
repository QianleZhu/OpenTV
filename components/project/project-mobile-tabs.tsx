"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { useLastWorkflowId } from "./use-last-workflow"

const tabs = [
  { seg: "", label: "概览" },
  { seg: "chat", label: "对话" },
  { seg: "workflow", label: "工作流" },
  { seg: "knowledge", label: "知识库" },
  { seg: "skills", label: "技巧库" },
  { seg: "mcp", label: "MCP" },
  { seg: "assets", label: "资产" },
]

export function ProjectMobileTabs({ id, name }: { id: string; name: string }) {
  const pathname = usePathname()
  const base = `/projects/${id}`
  // 记住的工作流:直达上次那个,避免进 /workflow 后被 client 重定向、二次拉后端
  const workflowW = useLastWorkflowId(id)

  return (
    <div className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur lg:hidden">
      <div className="flex items-center gap-2 px-4 py-3">
        <Link href="/workspace" className="text-muted-foreground">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <span className="truncate font-heading text-base font-semibold tracking-tight text-ink">{name}</span>
      </div>
      <div className="flex gap-1 overflow-x-auto px-3 pb-2">
        {tabs.map((t) => {
          const segPath = t.seg ? `${base}/${t.seg}` : base
          const active = t.seg ? pathname.startsWith(segPath) : pathname === base
          const href =
            t.seg === "workflow" && workflowW ? `${segPath}?w=${workflowW}` : segPath
          return (
            <Link
              key={t.label}
              href={href}
              className={`shrink-0 rounded-full px-3 py-1.5 text-sm transition-colors ${
                active ? "bg-ink text-paper" : "text-muted-foreground"
              }`}
            >
              {t.label}
            </Link>
          )
        })}
      </div>
    </div>
  )
}
