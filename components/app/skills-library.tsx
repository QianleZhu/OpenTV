"use client"

// 技巧库管理(工作区级):在 workspace 增删改技巧。归当前活跃工作区,该工作区下所有画布的 Agent 可启用。
// 走组织级 API /api/skills;编辑态有「返回列表」。

import { useState } from "react"
import { ArrowLeft, Loader2, Plus, Trash2, Wand2 } from "lucide-react"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { cn } from "@/lib/utils"
import { SKILL_CATEGORIES, skillCategoryLabel, skillCategoryOrder } from "@/lib/skills/categories"

type SkillSummary = {
  id: string
  name: string
  description: string
  whenToUse?: string
  category: string
  source: string
  updatedAt: string
}

type Draft = {
  id?: string
  name: string
  description: string
  whenToUse: string
  category: string
  body: string
}

const inputCls =
  "w-full h-9 rounded-md border border-border bg-background px-3 text-sm text-ink outline-none transition-colors placeholder:text-muted-foreground/50 hover:border-foreground/25 focus:border-foreground/40"

const textareaCls =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-muted-foreground/50 hover:border-foreground/25 focus:border-foreground/40 font-mono"

export function SkillsLibrary({ initialItems }: { initialItems: SkillSummary[] }) {
  const [items, setItems] = useState<SkillSummary[]>(initialItems)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<string>("all") // 分类筛选
  const { confirm, dialog } = useConfirm()

  const base = `/api/skills`

  async function refresh() {
    const res = await fetch(base)
    if (res.ok) setItems(((await res.json()) as { skills: SkillSummary[] }).skills)
  }

  async function openEdit(id: string) {
    setError(null)
    setBusy(true)
    try {
      const res = await fetch(`${base}/${id}`)
      if (!res.ok) return setError("加载失败")
      const { skill } = await res.json()
      setDraft({
        id: skill.id,
        name: skill.name,
        description: skill.description,
        whenToUse: skill.whenToUse || "",
        category: skill.category,
        body: skill.body,
      })
    } catch {
      setError("网络异常")
    } finally {
      setBusy(false)
    }
  }

  function startNew() {
    setError(null)
    setDraft({ name: "", description: "", whenToUse: "", category: "general", body: "" })
  }

  async function save() {
    if (!draft) return
    if (!draft.name.trim()) return setError("请填写名称")
    if (!draft.body.trim()) return setError("请填写技巧正文")
    setBusy(true)
    setError(null)
    try {
      const body = JSON.stringify({
        name: draft.name.trim(),
        description: draft.description.trim() || undefined,
        whenToUse: draft.whenToUse.trim() || undefined,
        category: draft.category,
        body: draft.body,
      })
      const res = draft.id
        ? await fetch(`${base}/${draft.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body })
        : await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body })
      if (!res.ok) {
        setError(((await res.json()) as { error?: string }).error ?? "保存失败")
        return
      }
      await refresh()
      setDraft(null)
    } catch {
      setError("网络异常,请重试")
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: string) {
    const ok = await confirm({ title: "确定删除此技巧？", danger: true })
    if (!ok) return
    setBusy(true)
    try {
      const res = await fetch(`${base}/${id}`, { method: "DELETE" })
      if (res.ok) {
        await refresh()
        setDraft(null)
      }
    } finally {
      setBusy(false)
    }
  }

  /* ---------------- 编辑 / 新建 ---------------- */
  if (draft) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-8">
        <button
          onClick={() => setDraft(null)}
          className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          返回
        </button>
        <h2 className="mb-5 font-heading text-lg font-semibold tracking-tight text-ink">
          {draft.id ? "编辑技巧" : "新建技巧"}
        </h2>

        <div className="flex flex-col gap-5">
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">名称</span>
            <input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="如：悬疑感开头写法"
              className={inputCls}
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">
              描述 <span className="font-normal text-muted-foreground">(可空)</span>
            </span>
            <input
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              placeholder="简要概括技巧内容"
              className={inputCls}
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">
              何时使用 <span className="font-normal text-muted-foreground">(可空)</span>
            </span>
            <textarea
              value={draft.whenToUse}
              onChange={(e) => setDraft({ ...draft, whenToUse: e.target.value })}
              placeholder="当…时用(触发式,让 Agent 判断该不该读取)"
              rows={2}
              className={textareaCls}
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">
              分类 <span className="font-normal text-muted-foreground">(决定在脚本生成器哪一步可选)</span>
            </span>
            <select
              value={draft.category}
              onChange={(e) => setDraft({ ...draft, category: e.target.value })}
              className={inputCls}
            >
              {SKILL_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
              {/* 历史遗留分类(如 video):保留可选,避免旧数据丢分类 */}
              {!SKILL_CATEGORIES.some((c) => c.value === draft.category) && (
                <option value={draft.category}>{draft.category}(旧分类)</option>
              )}
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">提示词正文 (Markdown)</span>
            <textarea
              value={draft.body}
              onChange={(e) => setDraft({ ...draft, body: e.target.value })}
              placeholder="填写具体的 Prompt 技巧内容..."
              rows={12}
              className={textareaCls}
            />
          </label>

          {error && <p className="text-xs text-destructive">{error}</p>}

          <div className="flex items-center justify-between border-t border-border pt-5">
            <div className="flex items-center gap-3">
              <button
                onClick={save}
                disabled={busy}
                className="inline-flex items-center justify-center rounded-lg bg-ink px-5 py-2 text-sm font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                保存
              </button>
              {draft.id && (
                <button
                  onClick={() => remove(draft.id!)}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground transition-colors hover:border-destructive/40 hover:text-destructive disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  删除
                </button>
              )}
            </div>
          </div>
        </div>
        {dialog}
      </div>
    )
  }

  /* ---------------- 列表 ---------------- */
  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <div className="mb-6 flex items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-2xl font-semibold tracking-tight text-ink">技巧库 (Skills)</h2>
          <p className="mt-1.5 text-sm text-muted-foreground">
            把常用的提示词模板、创作手艺沉淀在这里——本工作区共享,画布里的 Agent 可在配置中启用。
          </p>
        </div>
        <button
          onClick={startNew}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-ink px-4 py-2 text-sm font-medium text-paper shadow-sm transition-opacity hover:opacity-90"
        >
          <Plus className="h-4 w-4" />
          新建
        </button>
      </div>

      {error && <p className="mb-3 text-xs text-destructive">{error}</p>}
      {busy && !draft && (
        <div className="mb-4 flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          加载中...
        </div>
      )}

      {/* 分类筛选 */}
      {items.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          {[{ value: "all", label: "全部" }, ...SKILL_CATEGORIES].map((c) => {
            const count = c.value === "all" ? items.length : items.filter((i) => i.category === c.value).length
            if (c.value !== "all" && count === 0) return null
            return (
              <button
                key={c.value}
                onClick={() => setFilter(c.value)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs transition-colors",
                  filter === c.value
                    ? "border-foreground bg-accent font-medium text-ink"
                    : "border-border text-muted-foreground hover:border-foreground/30 hover:text-ink",
                )}
              >
                {c.label}
                <span className="ml-1 opacity-60">{count}</span>
              </button>
            )
          })}
        </div>
      )}

      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border py-16 text-center">
          <Wand2 className="h-8 w-8 text-muted-foreground/50" />
          <p className="text-sm text-muted-foreground">还没有技巧。点「新建」添加你的第一条专属手艺。</p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {items
            .filter((i) => filter === "all" || i.category === filter)
            .sort((a, b) => skillCategoryOrder(a.category) - skillCategoryOrder(b.category))
            .map((item) => (
            <div
              key={item.id}
              className="group relative flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3.5 shadow-sm transition-all hover:border-foreground/20 hover:shadow-md"
            >
              <button onClick={() => openEdit(item.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground transition-colors group-hover:text-ink">
                  <Wand2 className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-ink">{item.name}</span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    {skillCategoryLabel(item.category)} · {item.whenToUse || item.description || "无描述"}
                  </span>
                </span>
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  remove(item.id)
                }}
                disabled={busy}
                title="删除"
                aria-label="删除"
                className="shrink-0 rounded-md p-1.5 text-muted-foreground/50 opacity-0 transition-all hover:bg-accent hover:text-destructive group-hover:opacity-100 disabled:opacity-40"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
      {dialog}
    </div>
  )
}
