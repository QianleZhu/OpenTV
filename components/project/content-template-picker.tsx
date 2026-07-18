"use client"

// 新建内容时的「选模板」界面:每个模板 = 一套预置结构。创作者点一下就进友好表单,
// 不必自己想字段。纯展示 + 选择,无技术字样。

import { motion } from "motion/react"
import {
  BookText,
  Users,
  Package,
  Clapperboard,
  Film,
  Megaphone,
  FilePlus,
  FileText,
  ArrowLeft,
  type LucideIcon,
} from "lucide-react"
import type { ContentTemplate } from "@/lib/content/templates"

const ICONS: Record<string, LucideIcon> = {
  book: BookText,
  users: Users,
  package: Package,
  clapperboard: Clapperboard,
  film: Film,
  megaphone: Megaphone,
  "file-plus": FilePlus,
}

export function ContentTemplatePicker({
  templates,
  onPick,
  onCancel,
}: {
  templates: ContentTemplate[]
  onPick: (template: ContentTemplate) => void
  onCancel?: () => void
}) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-4">
        {onCancel && (
          <button
            onClick={onCancel}
            className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted"
            aria-label="返回"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
        )}
        <h2 className="font-heading text-xl font-semibold tracking-tight text-ink">想创作点什么?</h2>
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {templates.map((t) => {
          const Icon = ICONS[t.icon] ?? FileText
          return (
            <motion.button
              key={t.id}
              onClick={() => onPick(t)}
              whileHover={{ y: -2 }}
              transition={{ type: "spring", stiffness: 400, damping: 30 }}
              className="group flex flex-col items-start gap-4 rounded-xl border border-border bg-card p-5 text-left shadow-sm transition-all hover:border-foreground/20 hover:shadow-md"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-muted text-foreground transition-colors group-hover:bg-accent group-hover:text-ink">
                <Icon className="h-6 w-6" />
              </div>
              <div className="flex flex-col gap-1">
                <h3 className="font-semibold tracking-tight text-ink">{t.name}</h3>
                {t.description && (
                  <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">{t.description}</p>
                )}
              </div>
            </motion.button>
          )
        })}
      </div>
    </div>
  )
}
