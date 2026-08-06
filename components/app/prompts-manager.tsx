"use client"

// 系统提示词管理:分组列表 + 就地编辑。
//
// 心智模型要在 UI 里立住:**代码默认值 + 覆盖**。
//   · 没覆盖 = 用代码里的默认(随版本更新)
//   · 保存 = 写覆盖,立即生效,且**钉住**这条(以后代码默认更新也不再跟随,直到恢复默认)
//   · 恢复默认 = 删覆盖
import { useMemo, useState } from "react"
import { Check, Loader2, Pencil, RotateCcw, X } from "lucide-react"
import { useToast } from "@/components/ui/toast"
import { cn } from "@/lib/utils"

export interface PromptStatus {
  key: string
  label: string
  group: string
  description: string
  variables: string[]
  defaultBody: string
  override: { body: string; updatedAt: string } | null
}

export function PromptsManager({ initialPrompts }: { initialPrompts: PromptStatus[] }) {
  const [prompts, setPrompts] = useState(initialPrompts)
  const groups = useMemo(() => {
    const m = new Map<string, PromptStatus[]>()
    for (const p of prompts) {
      if (!m.has(p.group)) m.set(p.group, [])
      m.get(p.group)!.push(p)
    }
    return [...m.entries()]
  }, [prompts])

  const overridden = prompts.filter((p) => p.override).length

  return (
    <div className="mx-auto max-w-4xl">
      <header className="mb-6">
        <h1 className="font-heading text-2xl font-semibold tracking-tight text-ink">系统提示词</h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          改完<strong className="text-ink">立即生效</strong>,不用部署。没改过的条目跟随代码默认值
          (随版本更新);保存过的会钉住你的版本,「恢复默认」才重新跟随。
          {overridden > 0 && <span className="ml-1 text-vermilion">当前 {overridden} 条已覆盖。</span>}
        </p>
      </header>

      <div className="space-y-8">
        {groups.map(([group, items]) => (
          <section key={group}>
            <h2 className="mb-2.5 text-sm font-semibold tracking-tight text-ink">{group}</h2>
            <div className="space-y-2">
              {items.map((p) => (
                <PromptCard
                  key={p.key}
                  prompt={p}
                  onChange={(next) =>
                    setPrompts((prev) => prev.map((x) => (x.key === next.key ? next : x)))
                  }
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}

function PromptCard({
  prompt,
  onChange,
}: {
  prompt: PromptStatus
  onChange: (next: PromptStatus) => void
}) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [showDefault, setShowDefault] = useState(false)

  const effective = prompt.override?.body ?? prompt.defaultBody
  const text = draft ?? effective
  const dirty = draft !== null && draft !== effective
  // 声明了的变量在正文里不见了 → 大概率要出问题,提醒但不拦(也许是有意删)
  const missingVars = prompt.variables.filter((v) => !text.includes(`{{${v}}}`))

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
      onChange({ ...prompt, override: { body: draft!, updatedAt: new Date().toISOString() } })
      setDraft(null)
      toast("已保存,立即生效", "success")
    } catch (e) {
      toast("保存失败", "error", { description: e instanceof Error ? e.message : "请重试" })
    } finally {
      setBusy(false)
    }
  }

  async function reset() {
    if (busy) return
    if (!window.confirm(`恢复「${prompt.label}」为代码默认值?你的覆盖会被删除。`)) return
    setBusy(true)
    try {
      const res = await fetch(`/api/admin/prompts/${encodeURIComponent(prompt.key)}`, {
        method: "DELETE",
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      onChange({ ...prompt, override: null })
      setDraft(null)
      toast("已恢复默认", "success")
    } catch (e) {
      toast("恢复失败", "error", { description: e instanceof Error ? e.message : "请重试" })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-xl border border-border bg-card shadow-sm">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2.5 px-4 py-3 text-left"
      >
        <span className="text-sm font-medium text-ink">{prompt.label}</span>
        {prompt.override ? (
          <span className="rounded-full bg-vermilion/10 px-2 py-0.5 text-[10px] font-medium text-vermilion">
            已覆盖 · {prompt.override.updatedAt.slice(0, 10)}
          </span>
        ) : (
          <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] text-muted-foreground">
            默认
          </span>
        )}
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {prompt.description}
        </span>
        <Pencil className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      </button>

      {open && (
        <div className="border-t border-border px-4 py-3">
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
            rows={Math.min(24, Math.max(8, text.split("\n").length + 1))}
            spellCheck={false}
            className="w-full resize-y rounded-lg border border-border bg-paper px-3 py-2.5 font-mono text-xs leading-relaxed text-ink outline-none transition-colors focus:border-vermilion"
          />

          {missingVars.length > 0 && (
            <p className="mt-1 text-[11px] text-destructive">
              ⚠ 正文缺少 {missingVars.map((v) => `{{${v}}}`).join("、")} —— 对应内容将不会被注入。
            </p>
          )}

          <div className="mt-2 flex items-center gap-2">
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
                onClick={() => setDraft(null)}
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

          {showDefault && prompt.override && (
            <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-accent p-3 font-mono text-[11px] leading-relaxed text-muted-foreground whitespace-pre-wrap">
              {prompt.defaultBody}
            </pre>
          )}
        </div>
      )}
    </div>
  )
}
