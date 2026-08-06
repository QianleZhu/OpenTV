"use client"

// 系统提示词管理:画布 / 工作流双模块页签 + 卡片网格(分页)+ 弹窗编辑。
//
// 心智模型要在 UI 里立住:**代码默认值 + 覆盖**。
//   · 没覆盖 = 用代码里的默认(随版本更新)
//   · 保存 = 写覆盖,立即生效,且**钉住**这条(以后代码默认更新也不再跟随,直到恢复默认)
//   · 恢复默认 = 删覆盖
import { useEffect, useMemo, useState } from "react"
import { Check, ChevronLeft, ChevronRight, Loader2, RotateCcw, X } from "lucide-react"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { useToast } from "@/components/ui/toast"
import { cn } from "@/lib/utils"

export interface PromptStatus {
  key: string
  module: "canvas" | "workflow"
  label: string
  group: string
  description: string
  variables: string[]
  defaultBody: string
  override: { body: string; updatedAt: string } | null
}

const MODULES = [
  { id: "canvas", label: "画布", hint: "脚本节点分镜引擎 + 侧边 Agent" },
  { id: "workflow", label: "工作流", hint: "剧本人生管线 + 风格包" },
] as const

const PAGE_SIZE = 8

export function PromptsManager({ initialPrompts }: { initialPrompts: PromptStatus[] }) {
  const [prompts, setPrompts] = useState(initialPrompts)
  const [module, setModule] = useState<PromptStatus["module"]>("canvas")
  const [page, setPage] = useState(0)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)

  const visible = useMemo(() => prompts.filter((p) => p.module === module), [prompts, module])
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount - 1)
  const pageItems = visible.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE)
  const selected = selectedKey ? (prompts.find((p) => p.key === selectedKey) ?? null) : null

  return (
    <div className="mx-auto max-w-5xl">
      <header className="mb-5">
        <h1 className="font-heading text-2xl font-semibold tracking-tight text-ink">系统提示词</h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          改完<strong className="text-ink">立即生效</strong>,不用部署。没改过的条目跟随代码默认值
          (随版本更新);保存过的会钉住你的版本,「恢复默认」才重新跟随。
        </p>
      </header>

      {/* 模块页签 */}
      <div className="mb-5 flex items-center gap-1 rounded-lg border border-border bg-card p-1 shadow-sm sm:inline-flex">
        {MODULES.map((m) => {
          const count = prompts.filter((p) => p.module === m.id).length
          const overridden = prompts.filter((p) => p.module === m.id && p.override).length
          const active = module === m.id
          return (
            <button
              key={m.id}
              onClick={() => {
                setModule(m.id)
                setPage(0)
              }}
              title={m.hint}
              className={cn(
                "flex-1 rounded-md px-4 py-1.5 text-sm font-medium transition-colors sm:flex-none",
                active ? "bg-ink text-paper" : "text-muted-foreground hover:text-ink",
              )}
            >
              {m.label}
              <span className={cn("ml-1.5 text-xs", active ? "text-paper/60" : "text-muted-foreground/60")}>
                {overridden > 0 ? `${overridden}/${count}` : count}
              </span>
            </button>
          )
        })}
        <span className="ml-3 hidden text-xs text-muted-foreground sm:inline">
          {MODULES.find((m) => m.id === module)?.hint} · 数字 = 已覆盖/总数
        </span>
      </div>

      {/* 卡片网格 */}
      <div className="grid gap-3 sm:grid-cols-2">
        {pageItems.map((p) => (
          <button
            key={p.key}
            onClick={() => setSelectedKey(p.key)}
            className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 text-left shadow-sm transition-all hover:border-foreground/20 hover:shadow-md"
          >
            <div className="flex w-full items-center gap-2">
              <span className="truncate rounded-full bg-accent px-2 py-0.5 text-[10px] text-muted-foreground">
                {p.group}
              </span>
              <span className="min-w-0 flex-1" />
              {p.override ? (
                <span className="shrink-0 rounded-full bg-vermilion/10 px-2 py-0.5 text-[10px] font-medium text-vermilion">
                  已覆盖 · {p.override.updatedAt.slice(0, 10)}
                </span>
              ) : (
                <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-[10px] text-muted-foreground">
                  默认
                </span>
              )}
            </div>
            <div className="text-sm font-semibold tracking-tight text-ink">{p.label}</div>
            <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{p.description}</p>
            <code className="mt-auto font-mono text-[10px] text-muted-foreground/60">{p.key}</code>
          </button>
        ))}
      </div>

      {/* 分页 */}
      {pageCount > 1 && (
        <div className="mt-5 flex items-center justify-center gap-3 text-sm">
          <button
            onClick={() => setPage((v) => Math.max(0, v - 1))}
            disabled={safePage === 0}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:text-ink disabled:opacity-30"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            上一页
          </button>
          <span className="text-xs text-muted-foreground">
            第 {safePage + 1} / {pageCount} 页 · 共 {visible.length} 条
          </span>
          <button
            onClick={() => setPage((v) => Math.min(pageCount - 1, v + 1))}
            disabled={safePage >= pageCount - 1}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:text-ink disabled:opacity-30"
          >
            下一页
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {selected && (
        <PromptEditorModal
          key={selected.key}
          prompt={selected}
          onChange={(next) => setPrompts((prev) => prev.map((x) => (x.key === next.key ? next : x)))}
          onClose={() => setSelectedKey(null)}
        />
      )}
    </div>
  )
}

function PromptEditorModal({
  prompt,
  onChange,
  onClose,
}: {
  prompt: PromptStatus
  onChange: (next: PromptStatus) => void
  onClose: () => void
}) {
  const toast = useToast()
  const { confirm, dialog } = useConfirm()
  const [draft, setDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [showDefault, setShowDefault] = useState(false)
  // 确认弹窗开着时,Esc 由它自己消费,别让编辑弹窗跟着连锁关闭
  const [confirming, setConfirming] = useState(false)

  const effective = prompt.override?.body ?? prompt.defaultBody
  const text = draft ?? effective
  const dirty = draft !== null && draft !== effective
  // 声明了的变量在正文里不见了 → 大概率要出问题,提醒但不拦(也许是有意删)
  const missingVars = prompt.variables.filter((v) => !text.includes(`{{${v}}}`))

  async function requestClose() {
    if (confirming) return
    if (dirty) {
      setConfirming(true)
      const ok = await confirm({
        title: "有未保存的改动",
        message: "关闭后这次的修改会丢失。",
        confirmText: "不保存,关闭",
        cancelText: "继续编辑",
        danger: true,
      })
      setConfirming(false)
      if (!ok) return
    }
    onClose()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !confirming) void requestClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  async function save() {
    if (!dirty || busy) return
    setBusy(true)
    try {
      const res = await fetch(`/api/admin/prompts/${encodeURIComponent(prompt.key)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: draft }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
      const isUpdate = !!prompt.override
      onChange({ ...prompt, override: { body: draft!, updatedAt: new Date().toISOString() } })
      setDraft(null)
      toast(isUpdate ? "已更新覆盖,立即生效" : "已保存覆盖,立即生效", "success", {
        description: `「${prompt.label}」下一次生成即使用新提示词。`,
      })
    } catch (e) {
      toast("保存失败", "error", { description: e instanceof Error ? e.message : "请重试" })
    } finally {
      setBusy(false)
    }
  }

  async function reset() {
    if (busy || confirming) return
    setConfirming(true)
    const ok = await confirm({
      title: `恢复「${prompt.label}」为默认值?`,
      message: "你的覆盖会被删除,该条目重新跟随代码默认值。",
      confirmText: "恢复默认",
      danger: true,
    })
    setConfirming(false)
    if (!ok) return
    setBusy(true)
    try {
      const res = await fetch(`/api/admin/prompts/${encodeURIComponent(prompt.key)}`, {
        method: "DELETE",
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      onChange({ ...prompt, override: null })
      setDraft(null)
      toast("已恢复默认", "success", {
        description: `「${prompt.label}」的覆盖已删除,重新跟随代码默认值。`,
      })
    } catch (e) {
      toast("恢复失败", "error", { description: e instanceof Error ? e.message : "请重试" })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) void requestClose()
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl">
        {/* 头部 */}
        <div className="flex items-center gap-2.5 border-b border-border px-5 py-3.5">
          <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] text-muted-foreground">
            {prompt.group}
          </span>
          <span className="text-sm font-semibold tracking-tight text-ink">{prompt.label}</span>
          {prompt.override ? (
            <span className="rounded-full bg-vermilion/10 px-2 py-0.5 text-[10px] font-medium text-vermilion">
              已覆盖 · {prompt.override.updatedAt.slice(0, 10)}
            </span>
          ) : (
            <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] text-muted-foreground">默认</span>
          )}
          <button
            onClick={() => void requestClose()}
            className="ml-auto rounded-md p-1 text-muted-foreground transition-colors hover:text-ink"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 正文 */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <p className="mb-2 text-xs leading-relaxed text-muted-foreground">{prompt.description}</p>
          <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
            <code className="rounded bg-accent px-1.5 py-0.5 font-mono text-[10px]">{prompt.key}</code>
            {prompt.variables.map((v) => (
              <code
                key={v}
                className={cn(
                  "rounded px-1.5 py-0.5 font-mono text-[10px]",
                  missingVars.includes(v)
                    ? "bg-destructive/10 text-destructive"
                    : "bg-accent text-muted-foreground",
                )}
                title={missingVars.includes(v) ? "正文里没有这个变量,运行时不会被插值" : "运行时插值"}
              >
                {`{{${v}}}`}
              </code>
            ))}
          </div>

          <textarea
            value={text}
            onChange={(e) => setDraft(e.target.value)}
            rows={Math.min(22, Math.max(10, text.split("\n").length + 1))}
            spellCheck={false}
            className="w-full resize-y rounded-lg border border-border bg-paper px-3 py-2.5 font-mono text-xs leading-relaxed text-ink outline-none transition-colors focus:border-vermilion"
          />

          {missingVars.length > 0 && (
            <p className="mt-1 text-[11px] text-destructive">
              ⚠ 正文缺少 {missingVars.map((v) => `{{${v}}}`).join("、")} —— 对应内容将不会被注入。
            </p>
          )}

          {showDefault && prompt.override && (
            <pre className="mt-3 max-h-64 overflow-auto rounded-lg bg-accent p-3 font-mono text-[11px] leading-relaxed text-muted-foreground whitespace-pre-wrap">
              {prompt.defaultBody}
            </pre>
          )}
        </div>

        {/* 操作栏 */}
        <div className="flex items-center gap-2 border-t border-border px-5 py-3">
          <button
            onClick={() => void save()}
            disabled={!dirty || busy}
            className="inline-flex items-center gap-1.5 rounded-md bg-ink px-3 py-1.5 text-xs font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-30"
          >
            {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
            保存(立即生效)
          </button>
          {dirty && (
            <button
              onClick={() => {
                setDraft(null)
                toast("已放弃改动", "info")
              }}
              className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:text-ink"
            >
              <X className="h-3 w-3" />
              放弃改动
            </button>
          )}
          {prompt.override && (
            <button
              onClick={() => void reset()}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:border-destructive/40 hover:text-destructive"
            >
              <RotateCcw className="h-3 w-3" />
              恢复默认
            </button>
          )}
          {prompt.override && (
            <button
              onClick={() => setShowDefault((v) => !v)}
              className="ml-auto text-[11px] text-muted-foreground underline-offset-2 hover:underline"
            >
              {showDefault ? "收起默认值" : "对照默认值"}
            </button>
          )}
        </div>
      </div>
      {dialog}
    </div>
  )
}
