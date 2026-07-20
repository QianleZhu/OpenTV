"use client"

// 运行前预览:把内容库里(微电影)各分镜组的结构化字段,按生产线同一套逻辑现场编译成
// 会发给 Seedance 的定稿提示词——让人在花钱生成前就看清「实际会发出去的是什么」。
// 只读:改内容请编辑上面的字段;编译是确定性的,这里显示的与生产时一字不差。

import { useState } from "react"
import { ChevronDown, Eye } from "lucide-react"
import { compileFilmPrompt } from "@/lib/content/film-prompt"

export function CompiledPromptPreview({ data }: { data: unknown }) {
  const [open, setOpen] = useState(false)
  const d = (data ?? {}) as { shotGroups?: unknown }
  const groups = Array.isArray(d.shotGroups) ? d.shotGroups : []
  // 非微电影(无分镜组)不显示
  if (groups.length === 0) return null

  return (
    <section className="mt-8 rounded-xl border border-border bg-card shadow-sm">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left"
      >
        <span className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Eye className="h-4 w-4 text-vermilion" />
          运行前预览 · 各分镜组编译后的 Seedance 提示词({groups.length} 组)
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div className="border-t border-border">
          <p className="px-4 py-2.5 text-xs text-muted-foreground">
            这是生产时会发给 Seedance 的定稿提示词(由共享风格 + 该组分镜/衔接/声音/负面**自动编译**)。
            只读——要改请编辑上面的结构化字段;@图片N 参考映射由工作流按绑定的定妆图自动补在最前。
          </p>
          <div className="divide-y divide-border">
            {groups.map((g, i) => {
              const { prompt, durationSec } = compileFilmPrompt(data, i)
              const section =
                g && typeof g === "object" && typeof (g as { section?: unknown }).section === "string"
                  ? (g as { section: string }).section
                  : ""
              return (
                <div key={i} className="px-4 py-3">
                  <div className="mb-1.5 flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-medium text-ink">{section || `分镜组 ${i + 1}`}</span>
                    <span>· 第 {i + 1} 组 · {durationSec}s</span>
                  </div>
                  <pre className="thin-scrollbar max-h-72 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed text-ink">
                    {prompt || "(该组尚无可编译内容——补齐 shots[] 与共享风格字段)"}
                  </pre>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}
