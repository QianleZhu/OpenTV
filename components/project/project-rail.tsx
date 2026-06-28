"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { motion } from "motion/react"
import {
  LayoutDashboard,
  MessagesSquare,
  BookOpen,
  Plug,
  Workflow,
  FolderOpen,
  ArrowLeft,
  Sparkles,
  Users,
} from "lucide-react"

const tabs = [
  { seg: "", label: "概览", icon: LayoutDashboard },
  { seg: "chat", label: "Agent 对话", icon: MessagesSquare },
  { seg: "workflow", label: "工作流", icon: Workflow },
  { seg: "knowledge", label: "知识库", icon: BookOpen },
  { seg: "mcp", label: "MCP", icon: Plug },
  { seg: "assets", label: "资产库", icon: FolderOpen },
  { seg: "team", label: "团队", icon: Users },
]

export function ProjectRail({ id, name }: { id: string; name: string }) {
  const pathname = usePathname()
  const base = `/projects/${id}`

  return (
    <aside
      aria-label={`${name} 项目导航`}
      className="sticky top-0 hidden h-screen w-[76px] shrink-0 flex-col items-center border-r border-border bg-sidebar py-4 lg:flex"
    >
      <Link
        href="/workspace"
        className="group flex h-10 w-10 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
        title="返回工作台"
      >
        <ArrowLeft className="h-[18px] w-[18px]" />
      </Link>

      <div className="my-3 h-px w-8 bg-border" />

      <nav className="flex flex-1 flex-col items-center gap-1.5">
        {tabs.map((t) => {
          const href = t.seg ? `${base}/${t.seg}` : base
          const active = t.seg
            ? pathname.startsWith(href)
            : pathname === base
          const Icon = t.icon
          return (
            <Link
              key={t.label}
              href={href}
              title={t.label}
              className={`group relative flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
                active ? "text-paper" : "text-muted-foreground hover:bg-accent hover:text-ink"
              }`}
            >
              {active && (
                <motion.span
                  layoutId="project-rail-active"
                  className="absolute inset-0 rounded-xl bg-ink"
                  transition={{ type: "spring", stiffness: 400, damping: 32 }}
                />
              )}
              <Icon className="relative z-10 h-[18px] w-[18px]" />
              <span className="pointer-events-none absolute left-full z-30 ml-2 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-xs text-paper opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                {t.label}
              </span>
            </Link>
          )
        })}
      </nav>

      <Link
        href="/workspace"
        className="flex h-10 w-10 items-center justify-center rounded-xl bg-vermilion/10 text-vermilion"
        title="Inspira"
      >
        <Sparkles className="h-[18px] w-[18px]" />
      </Link>
    </aside>
  )
}
