"use client"

import { useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useLastWorkflowId } from "./use-last-workflow"
import { useRailCollapsed } from "./use-rail-collapse"
import { motion } from "motion/react"
import {
  LayoutDashboard,
  MessagesSquare,
  BookOpen,
  Library,
  Plug,
  Workflow,
  FolderOpen,
  ArrowLeft,
  Sparkles,
  Users,
  PanelLeftClose,
  PanelLeftOpen,
  Wand2,
} from "lucide-react"

const tabs = [
  { seg: "", label: "概览", icon: LayoutDashboard },
  { seg: "chat", label: "Agent 对话", icon: MessagesSquare },
  { seg: "content", label: "内容库", icon: Library },
  { seg: "workflow", label: "工作流", icon: Workflow },
  { seg: "knowledge", label: "知识库", icon: BookOpen },
  { seg: "skills", label: "技巧库", icon: Wand2 },
  { seg: "mcp", label: "MCP", icon: Plug },
  { seg: "assets", label: "资产库", icon: FolderOpen },
  { seg: "team", label: "团队", icon: Users },
]

export function ProjectRail({ id, name }: { id: string; name: string }) {
  const pathname = usePathname()
  const base = `/projects/${id}`
  // 默认展开,可手动收起(会话内保持,刷新恢复默认)
  const [expandedPref, setExpandedPref] = useState(true)
  // 页面(聊天分屏展开画布)可请求强制收起,减少杂乱;画布收起后恢复用户偏好
  const collapsedByPage = useRailCollapsed()
  const expanded = collapsedByPage ? false : expandedPref
  // 记住的工作流(前端持久化):直接链到上次那个,免得进 /workflow 后再被 client 重定向、
  // 二次拉后端 → 画布闪一下。useSyncExternalStore:SSR/首帧为空(与服务端一致,不报水合),
  // 水合后切到 localStorage 的真实值。
  const workflowW = useLastWorkflowId(id)

  function toggle() {
    setExpandedPref((prev) => !prev)
  }

  return (
    <aside
      aria-label={`${name} 项目导航`}
      className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border bg-sidebar py-4 transition-[width] duration-200 lg:flex ${
        expanded ? "w-56 px-3" : "w-[76px] items-center"
      }`}
    >
      {/* header: 返回 + 项目名 */}
      <div className={`flex items-center gap-2 ${expanded ? "px-1" : "flex-col"}`}>
        <Link
          href="/workspace"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
          title="返回工作台"
        >
          <ArrowLeft className="h-[18px] w-[18px]" />
        </Link>
        {expanded && (
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink" title={name}>
            {name}
          </span>
        )}
      </div>

      <div className={`my-3 h-px bg-border ${expanded ? "w-full" : "w-8"}`} />

      <nav className={`flex flex-1 flex-col gap-1.5 ${expanded ? "" : "items-center"}`}>
        {tabs.map((t) => {
          const segPath = t.seg ? `${base}/${t.seg}` : base
          // 激活判定用不带 query 的段路径;工作流链接带上记住的 ?w,直达上次那个
          const active = t.seg ? pathname.startsWith(segPath) : pathname === base
          const href =
            t.seg === "workflow" && workflowW ? `${segPath}?w=${workflowW}` : segPath
          const Icon = t.icon
          return (
            <Link
              key={t.label}
              href={href}
              title={expanded ? undefined : t.label}
              className={`group relative flex items-center rounded-xl transition-colors ${
                expanded ? "h-10 gap-3 px-3" : "h-11 w-11 justify-center"
              } ${active ? "text-paper" : "text-muted-foreground hover:bg-accent hover:text-ink"}`}
            >
              {active && (
                <motion.span
                  layoutId="project-rail-active"
                  className="absolute inset-0 rounded-xl bg-ink"
                  transition={{ type: "spring", stiffness: 400, damping: 32 }}
                />
              )}
              <Icon className="relative z-10 h-[18px] w-[18px] shrink-0" />
              {expanded ? (
                <span className="relative z-10 truncate text-sm">{t.label}</span>
              ) : (
                <span className="pointer-events-none absolute left-full z-30 ml-2 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-xs text-paper opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                  {t.label}
                </span>
              )}
            </Link>
          )
        })}
      </nav>

      {/* footer: 收起/展开 + 品牌 */}
      <div className={`flex items-center gap-1.5 ${expanded ? "px-1" : "flex-col"}`}>
        <button
          onClick={toggle}
          title={expanded ? "收起菜单" : "展开菜单"}
          aria-label={expanded ? "收起菜单" : "展开菜单"}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
        >
          {expanded ? (
            <PanelLeftClose className="h-[18px] w-[18px]" />
          ) : (
            <PanelLeftOpen className="h-[18px] w-[18px]" />
          )}
        </button>
        {expanded && <span className="flex-1" />}
        <Link
          href="/workspace"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ink text-paper"
          title="Inspira"
        >
          <Sparkles className="h-[18px] w-[18px]" />
        </Link>
      </div>
    </aside>
  )
}
