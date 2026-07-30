"use client"

// 项目卡片:骨架预览 + 形态标签 + 「···」菜单(重命名 / 删除)。
// 预览留白不放假封面;两种形态的骨架长得不一样——画布是散落的节点+连线,
// 工作流是一条首尾相接的流水线,扫一眼就能分辨。

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { motion } from "motion/react"
import { LayoutGrid, MoreHorizontal, Pencil, Trash2, Workflow } from "lucide-react"
import type { ProjectSummary } from "@/lib/projects"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { useToast } from "@/components/ui/toast"

/// 画布骨架:三块散开的「节点」+ 斜着的连线(像无限画布上摆开的节点图)
function CanvasSkeleton() {
  return (
    <svg viewBox="0 0 320 200" className="absolute inset-0 h-full w-full" aria-hidden>
      <path
        d="M78 66 L170 108 M170 108 L246 74 M170 108 L150 152"
        stroke="currentColor"
        strokeWidth="1.5"
        className="text-vermilion/25"
        fill="none"
      />
      <rect x="44" y="48" width="68" height="34" rx="7" className="fill-foreground/[0.07]" />
      <rect x="140" y="90" width="60" height="34" rx="7" className="fill-foreground/[0.09]" />
      <rect x="216" y="56" width="60" height="34" rx="7" className="fill-foreground/[0.06]" />
      <rect x="120" y="136" width="60" height="30" rx="7" className="fill-foreground/[0.05]" />
    </svg>
  )
}

/// 工作流骨架:四步一条直线串起来(像一条自动跑的流水线)
function WorkflowSkeleton() {
  return (
    <svg viewBox="0 0 320 200" className="absolute inset-0 h-full w-full" aria-hidden>
      <path
        d="M52 100 H268"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray="5 6"
        className="text-sage/40"
        fill="none"
      />
      {[40, 112, 184, 256].map((x, i) => (
        <rect
          key={x}
          x={x}
          y={84}
          width="32"
          height="32"
          rx="8"
          className={i === 0 ? "fill-foreground/[0.1]" : "fill-foreground/[0.06]"}
        />
      ))}
      {/* 箭头尖朝右:流水线是从左往右跑的 */}
      <path d="M99 100 l-7 -4 v8 z M171 100 l-7 -4 v8 z M243 100 l-7 -4 v8 z" className="fill-sage/55" />
    </svg>
  )
}

export function ProjectCard({ project }: { project: ProjectSummary }) {
  const router = useRouter()
  const toast = useToast()
  const { confirm, dialog } = useConfirm()
  const [menuOpen, setMenuOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(project.name)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const isCanvas = project.kind === "canvas"
  const KindIcon = isCanvas ? LayoutGrid : Workflow
  // 工作流的编排页还没建,点进去没东西——先只让画布可点
  const href = isCanvas ? `/canvas/${project.id}` : undefined

  useEffect(() => {
    if (!menuOpen) return
    const close = () => setMenuOpen(false)
    window.addEventListener("click", close)
    return () => window.removeEventListener("click", close)
  }, [menuOpen])

  useEffect(() => {
    if (renaming) inputRef.current?.select()
  }, [renaming])

  async function submitRename() {
    const next = name.trim()
    setRenaming(false)
    if (!next || next === project.name) {
      setName(project.name) // 空或没变:还原,不发请求
      return
    }
    setBusy(true)
    try {
      const res = await fetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: next }),
      })
      const data = (await res.json().catch(() => null)) as { name?: string; error?: string } | null
      if (!res.ok) throw new Error(data?.error || "重命名失败")
      toast(`已改名为「${data?.name ?? next}」`)
      router.refresh()
    } catch (e) {
      setName(project.name)
      toast(e instanceof Error ? e.message : "重命名失败,请重试", "error")
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    const ok = await confirm({
      title: `删除「${project.name}」?`,
      message: isCanvas
        ? "画布上的节点、分镜与生成记录都会一起隐藏。暂时没有恢复入口,想好再删。"
        : "这条工作流会从列表里消失。暂时没有恢复入口,想好再删。",
      confirmText: "删除",
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await fetch(`/api/projects/${project.id}`, { method: "DELETE" })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        throw new Error(data?.error || "删除失败")
      }
      toast(`已删除「${project.name}」`)
      router.refresh()
    } catch (e) {
      toast(e instanceof Error ? e.message : "删除失败,请重试", "error")
    } finally {
      setBusy(false)
    }
  }

  const preview = (
    // 只有这块裁剪(圆角),卡片外壳不加 overflow-hidden——否则下拉菜单会被切掉
    <div className="relative aspect-[16/10] overflow-hidden rounded-t-xl border-b border-border bg-background">
      {isCanvas ? <CanvasSkeleton /> : <WorkflowSkeleton />}
      <span
        className={`absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] ${
          isCanvas
            ? "border-vermilion/30 bg-vermilion/10 text-vermilion"
            : "border-sage/35 bg-sage/10 text-sage"
        }`}
      >
        <KindIcon className="h-3 w-3" />
        {isCanvas ? "画布" : "工作流"}
      </span>
    </div>
  )

  return (
    <motion.div
      whileHover={{ y: -2 }}
      transition={{ type: "spring", stiffness: 400, damping: 30 }}
      // 菜单打开时抬高层级,否则会被相邻卡片盖住
      className={`relative ${menuOpen ? "z-30" : ""}`}
    >
      <div
        className={`h-full rounded-xl border border-border bg-card shadow-sm transition-all hover:border-foreground/20 hover:shadow-md ${
          busy ? "opacity-60" : ""
        }`}
      >
        {href ? (
          <Link href={href} className="block">
            {preview}
          </Link>
        ) : (
          preview
        )}

        <div className="flex items-start gap-2 p-4">
          <div className="min-w-0 flex-1">
            {renaming ? (
              <input
                ref={inputRef}
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={submitRename}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void submitRename()
                  if (e.key === "Escape") {
                    setName(project.name)
                    setRenaming(false)
                  }
                }}
                maxLength={60}
                autoFocus
                className="w-full rounded-md border border-vermilion bg-background px-2 py-1 font-heading text-base font-semibold tracking-tight text-ink outline-none"
              />
            ) : href ? (
              <Link href={href}>
                <h3 className="truncate font-heading text-base font-semibold tracking-tight text-ink">
                  {name}
                </h3>
              </Link>
            ) : (
              <h3 className="truncate font-heading text-base font-semibold tracking-tight text-ink">
                {name}
              </h3>
            )}
            <p className="mt-1.5 text-xs text-muted-foreground">{project.updatedAt}</p>
          </div>

          <div className="relative shrink-0">
            <button
              aria-label="更多操作"
              onClick={(e) => {
                e.stopPropagation()
                setMenuOpen((v) => !v)
              }}
              className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-ink"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
            {menuOpen && (
              // 往上弹(bottom-full):卡片在网格最后一行时,往下弹会被容器裁掉
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute bottom-full right-0 z-40 mb-1 w-36 overflow-hidden rounded-lg border border-border bg-card py-1 shadow-lg"
              >
                <button
                  onClick={() => {
                    setMenuOpen(false)
                    setRenaming(true)
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-ink transition-colors hover:bg-accent"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  重命名
                </button>
                <button
                  onClick={() => {
                    setMenuOpen(false)
                    void remove()
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-destructive transition-colors hover:bg-destructive/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  删除
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
      {dialog}
    </motion.div>
  )
}
