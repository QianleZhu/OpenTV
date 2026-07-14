"use client"

import { use, useState } from "react"
import { FileText, FileType, Globe, Upload, Search, MoreVertical, Loader2, CheckCircle2, AlertCircle, BookOpen, Users, Lock } from "lucide-react"
import { KB_DOCS, getMember, type KbDoc } from "@/lib/project-data"

function ScopeBadge({ scope, owner }: { scope: KbDoc["scope"]; owner: string }) {
  if (scope === "shared")
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
        <Users className="h-3 w-3" /> 共享
      </span>
    )
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
      <Lock className="h-3 w-3" /> {getMember(owner).name} 独享
    </span>
  )
}

const typeIcon: Record<KbDoc["type"], React.ComponentType<{ className?: string }>> = {
  PDF: FileType,
  Markdown: FileText,
  网页: Globe,
  TXT: FileText,
}

function StatusBadge({ status }: { status: KbDoc["status"] }) {
  if (status === "ready")
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-sage/10 px-2 py-0.5 text-[11px] text-sage">
        <CheckCircle2 className="h-3 w-3" /> 已就绪
      </span>
    )
  if (status === "processing")
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[11px] text-foreground/70">
        <Loader2 className="h-3 w-3 animate-spin" /> 解析中
      </span>
    )
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] text-destructive">
      <AlertCircle className="h-3 w-3" /> 失败
    </span>
  )
}

export default function KnowledgePage({ params }: { params: Promise<{ id: string }> }) {
  use(params)
  const [q, setQ] = useState("")
  const [scope, setScope] = useState<"all" | "shared" | "private">("all")
  const docs = KB_DOCS.filter(
    (d) => d.name.toLowerCase().includes(q.toLowerCase()) && (scope === "all" || d.scope === scope),
  )
  const totalChunks = KB_DOCS.reduce((s, d) => s + d.chunks, 0)

  return (
    <div className="mx-auto w-full max-w-4xl px-5 pb-24 pt-6 sm:px-8 lg:pt-10">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight text-ink sm:text-3xl">知识库</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            喂给这条线的资料。Agent 写文案、核史实时会从这里检索——它就是这条线的「记忆」。
          </p>
        </div>
        <button className="inline-flex shrink-0 items-center gap-2 rounded-full bg-ink px-4 py-2.5 text-sm font-medium text-paper transition-transform hover:scale-[1.02]">
          <Upload className="h-4 w-4" /> 上传资料
        </button>
      </div>

      {/* stats */}
      <div className="mt-6 grid grid-cols-3 gap-3">
        {[
          { label: "资料", value: KB_DOCS.length },
          { label: "知识块", value: totalChunks.toLocaleString() },
          { label: "已就绪", value: KB_DOCS.filter((d) => d.status === "ready").length },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <p className="text-xs text-muted-foreground">{s.label}</p>
            <p className="mt-1 font-heading text-xl font-semibold tracking-tight text-ink">{s.value}</p>
          </div>
        ))}
      </div>

      {/* search + scope filter */}
      <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="flex flex-1 items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 shadow-sm">
          <Search className="h-4 w-4 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索资料…"
            className="flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div className="flex shrink-0 rounded-xl border border-border bg-card p-1 text-sm shadow-sm">
          {(
            [
              { id: "all", label: "全部" },
              { id: "shared", label: "团队共享" },
              { id: "private", label: "我的独享" },
            ] as const
          ).map((s) => (
            <button
              key={s.id}
              onClick={() => setScope(s.id)}
              className={`rounded-lg px-3 py-1.5 transition-colors ${
                scope === s.id ? "bg-ink text-paper" : "text-muted-foreground hover:text-ink"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* upload dropzone */}
      <label className="mt-4 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-card/50 py-8 text-center transition-all hover:border-foreground/20 hover:shadow-md">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-ink">
          <Upload className="h-5 w-5" />
        </span>
        <p className="text-sm text-foreground/80">拖拽文件到这里,或点击上传</p>
        <p className="text-xs text-muted-foreground">支持 PDF / Markdown / TXT / 网页链接</p>
      </label>

      {/* doc list */}
      <div className="mt-6 overflow-hidden rounded-xl border border-border">
        {docs.map((d, i) => {
          const Icon = typeIcon[d.type]
          return (
            <div
              key={d.id}
              className={`flex items-center gap-3 bg-card px-4 py-3.5 transition-colors hover:bg-accent/40 ${
                i !== docs.length - 1 ? "border-b border-border" : ""
              }`}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent text-ink">
                <Icon className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">{d.name}</p>
                <p className="text-xs text-muted-foreground">
                  {d.type} · {d.size} · {d.chunks} 块 · {d.updatedAt}
                </p>
              </div>
              <ScopeBadge scope={d.scope} owner={d.owner} />
              <StatusBadge status={d.status} />
              <button aria-label="更多" className="text-muted-foreground hover:text-ink">
                <MoreVertical className="h-4 w-4" />
              </button>
            </div>
          )
        })}
        {docs.length === 0 && (
          <div className="flex flex-col items-center gap-2 bg-card py-12 text-center">
            <BookOpen className="h-6 w-6 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">没有匹配的资料</p>
          </div>
        )}
      </div>
    </div>
  )
}
