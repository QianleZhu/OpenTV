"use client"

// 资料库:视听语言、布光、剪辑、生图质感这类**给人读**的手艺资料。
//
// 和技巧库(/skills)的分工:技巧库是喂给 LLM 的方法论(Agent read_skill 取全文),
// 这里是创作者自己翻的。同一块知识两边都能有,但写法不同。
//
// 布局是**卡片墙 → 详情页**,不是左目录 + 右正文:
// 摘要和标签是找资料时最有用的两样东西,目录式布局把它们全藏起来了,
// 只能靠标题猜;而且新建/编辑/删除在两栏布局里没有合适的落点。

import { useCallback, useEffect, useMemo, useState } from "react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import {
  ArrowLeft,
  BookOpen,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { useToast } from "@/components/ui/toast"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { Select } from "@/components/ui/select"
import { KNOWLEDGE_CATEGORIES, knowledgeCategoryLabel } from "@/lib/knowledge/categories"

type Doc = {
  id: string
  slug: string
  title: string
  summary: string
  category: string
  tags: string[]
  attribution: string
  source: string
  customized: boolean
  updatedAt: string
}
type Detail = Doc & { body: string }

type Draft = {
  slug: string | null // null = 新建
  title: string
  summary: string
  category: string
  tags: string
  body: string
}

const REMARK = [remarkGfm]

// 与画布 Agent 的正文排版同源(components/canvas/agent-chat-ui.tsx),字号放大一档:
// 那边是聊天气泡里的密排,这里是长文阅读
const PROSE =
  "max-w-full text-[15px] leading-[1.85] text-ink [&_a]:text-vermilion [&_a]:underline [&_blockquote]:my-3 [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground [&_code]:rounded [&_code]:bg-accent [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[13px] [&_h2]:mb-3 [&_h2]:mt-8 [&_h2]:font-heading [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:tracking-tight [&_h3]:mb-2 [&_h3]:mt-6 [&_h3]:font-medium [&_hr]:my-7 [&_hr]:border-border [&_li]:my-1 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-3 [&_strong]:font-semibold [&_strong]:text-ink [&_table]:my-4 [&_table]:w-full [&_table]:text-sm [&_td]:border [&_td]:border-border [&_td]:px-3 [&_td]:py-1.5 [&_th]:border [&_th]:border-border [&_th]:bg-accent/60 [&_th]:px-3 [&_th]:py-1.5 [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-6"

const emptyDraft = (): Draft => ({
  slug: null,
  title: "",
  summary: "",
  category: "general",
  tags: "",
  body: "",
})

export default function KnowledgePage() {
  const toast = useToast()
  const { confirm, dialog } = useConfirm()
  const [docs, setDocs] = useState<Doc[] | null>(null)
  const [reading, setReading] = useState<Detail | null>(null)
  const [loadingBody, setLoadingBody] = useState(false)
  const [query, setQuery] = useState("")
  const [cat, setCat] = useState("all")
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(
    () =>
      fetch("/api/knowledge", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { docs?: Doc[] } | null) => {
          if (!d?.docs) return toast("读取资料库失败", "error")
          setDocs(d.docs)
        })
        .catch(() => toast("读取资料库失败", "error")),
    [toast],
  )

  useEffect(() => {
    const t = setTimeout(() => void load(), 0) // 异步首载,避免 effect 内同步 setState
    return () => clearTimeout(t)
  }, [load])

  function openDoc(slug: string) {
    setLoadingBody(true)
    window.scrollTo({ top: 0 })
    fetch(`/api/knowledge/${slug}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { doc?: Detail } | null) => {
        if (!d?.doc) return toast("读取失败", "error")
        setReading(d.doc)
      })
      .catch(() => toast("读取失败", "error"))
      .finally(() => setLoadingBody(false))
  }

  async function save() {
    if (!draft) return
    if (!draft.title.trim()) return toast("请填写标题", "error")
    if (!draft.body.trim()) return toast("请填写正文", "error")

    setSaving(true)
    const payload = {
      title: draft.title.trim(),
      summary: draft.summary.trim(),
      category: draft.category,
      // 逗号分隔转数组,中英文逗号都认 —— 用户不该被输入法坑
      tags: draft.tags.split(/[,，]/).map((t) => t.trim()).filter(Boolean),
      body: draft.body,
    }
    const res = draft.slug
      ? await fetch(`/api/knowledge/${draft.slug}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        })
      : await fetch("/api/knowledge", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        })
    const data = (await res.json().catch(() => null)) as { doc?: Detail; error?: string } | null
    setSaving(false)
    if (!res.ok || !data?.doc) return toast(data?.error ?? "保存失败", "error")

    setDraft(null)
    await load()
    // 正在读这一篇的话,把正文也刷新掉,否则看到的还是改之前的
    if (reading) setReading(data.doc)
    toast("已保存", "success")
  }

  async function remove(doc: Doc) {
    const ok = await confirm({
      title: `删除《${doc.title}》?`,
      message:
        doc.source === "builtin"
          ? "这是随产品出厂的资料。删掉之后不会在下次更新时自动回来——需要的话可以重新写一篇。"
          : "删掉之后没法恢复。",
      confirmText: "删除",
      danger: true,
    })
    if (!ok) return
    const res = await fetch(`/api/knowledge/${doc.slug}`, { method: "DELETE" })
    if (!res.ok) return toast("删除失败", "error")
    setReading(null)
    await load()
    toast("已删除")
  }

  async function restore(doc: Doc) {
    const ok = await confirm({
      title: "恢复成出厂版本?",
      message: "你对这篇做的修改会被丢弃,换回随产品发布的原文。",
      confirmText: "恢复默认",
      danger: true,
    })
    if (!ok) return
    const res = await fetch(`/api/knowledge/${doc.slug}?restore=1`, { method: "PATCH" })
    const data = (await res.json().catch(() => null)) as { doc?: Detail; error?: string } | null
    if (!res.ok || !data?.doc) return toast(data?.error ?? "恢复失败", "error")
    await load()
    if (reading) setReading(data.doc)
    toast("已恢复默认")
  }

  const shown = useMemo(() => {
    if (!docs) return []
    const q = query.trim().toLowerCase()
    return docs.filter((d) => {
      if (cat !== "all" && d.category !== cat) return false
      if (!q) return true
      return (
        d.title.toLowerCase().includes(q) ||
        d.summary.toLowerCase().includes(q) ||
        d.tags.some((t) => t.toLowerCase().includes(q))
      )
    })
  }, [docs, query, cat])

  /* ── 阅读页 ── */
  if (reading) {
    return (
      <div className="mx-auto max-w-3xl">
        <button
          onClick={() => setReading(null)}
          className="mb-5 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" />
          返回资料库
        </button>

        <article className="rounded-xl border border-border bg-card p-7 shadow-sm sm:p-9">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
              {knowledgeCategoryLabel(reading.category)}
            </span>
            {reading.source === "builtin" && !reading.customized && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                内置
              </span>
            )}
            {reading.customized && (
              <span className="rounded-full bg-vermilion/10 px-2 py-0.5 text-[11px] text-vermilion">
                已自定义
              </span>
            )}
          </div>

          <h1 className="font-heading text-[28px] font-semibold leading-tight tracking-tight text-ink">
            {reading.title}
          </h1>
          {reading.summary && (
            <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{reading.summary}</p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {reading.tags.map((t) => (
              <span key={t} className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                {t}
              </span>
            ))}
            <span className="flex-1" />
            <button
              onClick={() =>
                setDraft({
                  slug: reading.slug,
                  title: reading.title,
                  summary: reading.summary,
                  category: reading.category,
                  tags: reading.tags.join("，"),
                  body: reading.body,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
            >
              <Pencil className="h-3.5 w-3.5" />
              编辑
            </button>
            {reading.customized && (
              <button
                onClick={() => void restore(reading)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                恢复默认
              </button>
            )}
            <button
              onClick={() => void remove(reading)}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 className="h-3.5 w-3.5" />
              删除
            </button>
          </div>

          <hr className="my-6 border-border" />

          <div className={PROSE}>
            <ReactMarkdown remarkPlugins={REMARK}>{reading.body}</ReactMarkdown>
          </div>

          {/* 转述第三方材料的必须署名(MIT 材料的要求) */}
          {reading.attribution && (
            <p className="mt-8 border-t border-border pt-4 text-xs leading-relaxed text-muted-foreground">
              来源:{reading.attribution}
            </p>
          )}
        </article>

        {draft && (
          <Editor
            draft={draft}
            setDraft={setDraft}
            onSave={() => void save()}
            saving={saving}
            onClose={() => setDraft(null)}
          />
        )}
        {dialog}
      </div>
    )
  }

  /* ── 卡片墙 ── */
  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-heading text-3xl font-semibold tracking-tight text-ink">资料库</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            视听语言、布光、剪辑、画面质感 —— 做片子之前值得先翻一翻的手艺。这里是
            <strong className="font-medium text-ink">给人读</strong>的；喂给 Agent 的方法论在
            <a href="/skills" className="ml-0.5 text-vermilion underline">技巧库</a>。
          </p>
        </div>
        <button
          onClick={() => setDraft(emptyDraft())}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper transition-opacity hover:opacity-90"
        >
          <Plus className="h-4 w-4" />
          写一篇
        </button>
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜标题、摘要或标签"
            className="w-full rounded-lg border border-border bg-background py-2 pl-9 pr-3 text-sm text-ink outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-foreground/40"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <CatChip label="全部" active={cat === "all"} onClick={() => setCat("all")} />
          {KNOWLEDGE_CATEGORIES.map((c) => (
            <CatChip
              key={c.value}
              label={c.label}
              active={cat === c.value}
              onClick={() => setCat(c.value)}
            />
          ))}
        </div>
      </div>

      {docs === null ? (
        <div className="flex items-center gap-2 py-16 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          读取中…
        </div>
      ) : shown.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border py-16 text-center text-sm text-muted-foreground">
          <BookOpen className="mx-auto mb-2 h-5 w-5" />
          没有匹配的资料
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((d) => (
            <button
              key={d.id}
              onClick={() => openDoc(d.slug)}
              disabled={loadingBody}
              className="group flex h-full flex-col rounded-xl border border-border bg-card p-5 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-foreground/20 hover:shadow-md disabled:opacity-60"
            >
              <div className="mb-2 flex items-center gap-1.5">
                <span className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
                  {knowledgeCategoryLabel(d.category)}
                </span>
                {d.customized && (
                  <span className="rounded-full bg-vermilion/10 px-1.5 py-0.5 text-[10px] text-vermilion">
                    已改
                  </span>
                )}
                {d.source === "user" && (
                  <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                    自建
                  </span>
                )}
              </div>
              <h3 className="font-heading text-[17px] font-semibold leading-snug tracking-tight text-ink">
                {d.title}
              </h3>
              <p className="mt-2 line-clamp-3 flex-1 text-[13px] leading-relaxed text-muted-foreground">
                {d.summary}
              </p>
              {d.tags.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1">
                  {d.tags.map((t) => (
                    <span
                      key={t}
                      className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              )}
            </button>
          ))}
        </div>
      )}

      {draft && (
        <Editor
          draft={draft}
          setDraft={setDraft}
          onSave={() => void save()}
          saving={saving}
          onClose={() => setDraft(null)}
        />
      )}
      {dialog}
    </div>
  )
}

function CatChip({
  label,
  active,
  onClick,
}: {
  label: string
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "rounded-full px-3 py-1.5 text-xs transition-colors",
        active ? "bg-ink text-paper" : "bg-muted text-muted-foreground hover:text-ink",
      )}
    >
      {label}
    </button>
  )
}

function Editor({
  draft,
  setDraft,
  onSave,
  saving,
  onClose,
}: {
  draft: Draft
  setDraft: (d: Draft) => void
  onSave: () => void
  saving: boolean
  onClose: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
        <header className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <h3 className="font-heading text-base font-semibold tracking-tight text-ink">
            {draft.slug ? "编辑资料" : "写一篇资料"}
          </h3>
          <button
            onClick={onClose}
            className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          <Field label="标题">
            <input
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              placeholder="例:布光语法：一个主光源就够了"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-foreground/40"
            />
          </Field>

          <Field label="摘要" hint="一句话说清这篇讲什么，卡片上显示的就是它">
            <input
              value={draft.summary}
              onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-ink outline-none transition-colors focus:border-foreground/40"
            />
          </Field>

          <div className="mb-4 grid gap-4 sm:grid-cols-2">
            <div>
              <span className="mb-1.5 block text-[13px] font-medium text-ink">分类</span>
              <Select
                value={draft.category}
                options={KNOWLEDGE_CATEGORIES.map((c) => ({ value: c.value, label: c.label }))}
                onChange={(v) => setDraft({ ...draft, category: v })}
              />
            </div>
            <Field label="标签" hint="逗号分隔，最多 8 个">
              <input
                value={draft.tags}
                onChange={(e) => setDraft({ ...draft, tags: e.target.value })}
                placeholder="15s，布光，质感"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-foreground/40"
              />
            </Field>
          </div>

          <Field label="正文（Markdown）">
            <textarea
              value={draft.body}
              onChange={(e) => setDraft({ ...draft, body: e.target.value })}
              rows={14}
              placeholder="## 小标题&#10;&#10;正文…支持表格、列表、加粗。"
              className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 font-mono text-[13px] leading-relaxed text-ink outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-foreground/40"
            />
          </Field>
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-border px-5 py-3.5">
          <button
            onClick={onClose}
            className="rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-ink"
          >
            取消
          </button>
          <button
            onClick={onSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            保存
          </button>
        </footer>
      </div>
    </div>
  )
}

function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <label className="mb-4 block">
      <span className="mb-1.5 block text-[13px] font-medium text-ink">
        {label}
        {hint && <span className="ml-1.5 font-normal text-muted-foreground">{hint}</span>}
      </span>
      {children}
    </label>
  )
}
