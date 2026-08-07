"use client"

// 资料库:视听语言、布光、剪辑、生图质感这类**给人读**的手艺资料。
//
// 和技巧库(/skills)的分工:技巧库是喂给 LLM 的方法论(Agent read_skill 取全文),
// 这里是创作者自己翻的。同一块知识两边都可以有,但写法不同 ——
// 给模型的要可执行,给人的要能看懂来龙去脉。
//
// 布局是「左目录 + 右正文」:资料是拿来查的,不是拿来滚的,
// 得能一眼看到全部有什么、随时跳。

import { useCallback, useEffect, useMemo, useState } from "react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { BookOpen, Loader2, Search } from "lucide-react"
import { cn } from "@/lib/utils"
import { useToast } from "@/components/ui/toast"
import { knowledgeCategoryLabel, knowledgeCategoryOrder } from "@/lib/knowledge/categories"

type Doc = {
  id: string
  slug: string
  title: string
  summary: string
  category: string
  tags: string[]
  attribution: string
  source: string
  updatedAt: string
  editable: boolean
}

const REMARK = [remarkGfm]

// 与画布 Agent 的正文排版对齐(components/canvas/agent-chat-ui.tsx),字号放大一档:
// 那边是聊天气泡里的密排,这里是长文阅读
const PROSE =
  "max-w-full text-[15px] leading-[1.85] text-ink [&_a]:text-vermilion [&_a]:underline [&_blockquote]:my-3 [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground [&_code]:rounded [&_code]:bg-accent [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[13px] [&_h2]:mb-3 [&_h2]:mt-8 [&_h2]:font-heading [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:tracking-tight [&_h3]:mb-2 [&_h3]:mt-6 [&_h3]:font-medium [&_hr]:my-7 [&_hr]:border-border [&_li]:my-1 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-3 [&_strong]:font-semibold [&_strong]:text-ink [&_table]:my-4 [&_table]:w-full [&_table]:text-sm [&_td]:border [&_td]:border-border [&_td]:px-3 [&_td]:py-1.5 [&_th]:border [&_th]:border-border [&_th]:bg-accent/60 [&_th]:px-3 [&_th]:py-1.5 [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-6"

export default function KnowledgePage() {
  const toast = useToast()
  const [docs, setDocs] = useState<Doc[] | null>(null)
  const [activeSlug, setActiveSlug] = useState<string | null>(null)
  const [body, setBody] = useState<string | null>(null)
  const [loadingBody, setLoadingBody] = useState(false)
  const [query, setQuery] = useState("")

  const openDoc = useCallback((slug: string) => {
    setActiveSlug(slug)
    setLoadingBody(true)
    setBody(null)
    fetch(`/api/knowledge/${slug}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { doc?: { body: string } } | null) => setBody(d?.doc?.body ?? "读取失败"))
      .catch(() => setBody("读取失败"))
      .finally(() => setLoadingBody(false))
  }, [])

  // 首载:列表回来后**顺手把第一篇的正文也拉了** —— 进页面就有东西看。
  // 别拆成「effect 监听 activeSlug 再去取」,那是在 effect 里直接 setState(有 lint 规则拦)
  useEffect(() => {
    const t = setTimeout(() => {
      fetch("/api/knowledge", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { docs?: Doc[] } | null) => {
          if (!d?.docs) return toast("读取资料库失败", "error")
          setDocs(d.docs)
          const first = d.docs[0]?.slug
          if (first) openDoc(first)
        })
        .catch(() => toast("读取资料库失败", "error"))
    }, 0)
    return () => clearTimeout(t)
  }, [toast, openDoc])

  const grouped = useMemo(() => {
    if (!docs) return []
    const q = query.trim().toLowerCase()
    const hit = q
      ? docs.filter(
          (d) =>
            d.title.toLowerCase().includes(q) ||
            d.summary.toLowerCase().includes(q) ||
            d.tags.some((t) => t.toLowerCase().includes(q)),
        )
      : docs
    const byCat = new Map<string, Doc[]>()
    for (const d of hit) byCat.set(d.category, [...(byCat.get(d.category) ?? []), d])
    return [...byCat.entries()].sort(
      ([a], [b]) => knowledgeCategoryOrder(a) - knowledgeCategoryOrder(b),
    )
  }, [docs, query])

  const active = docs?.find((d) => d.slug === activeSlug) ?? null

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6">
        <h2 className="font-heading text-3xl font-semibold tracking-tight text-ink">资料库</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          视听语言、布光、剪辑、画面质感 —— 做片子之前值得先翻一翻的手艺。
          这里是<strong className="font-medium text-ink">给人读</strong>的；
          喂给 Agent 的方法论在<a href="/skills" className="text-vermilion underline">技巧库</a>。
        </p>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        {/* 目录 */}
        <aside className="w-full shrink-0 lg:sticky lg:top-6 lg:w-64">
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜标题或标签"
              className="w-full rounded-lg border border-border bg-background py-2 pl-9 pr-3 text-sm text-ink outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-foreground/40"
            />
          </div>

          {docs === null ? (
            <div className="flex items-center gap-2 px-3 py-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              读取中…
            </div>
          ) : grouped.length === 0 ? (
            <p className="px-3 py-6 text-sm text-muted-foreground">没有匹配的资料</p>
          ) : (
            grouped.map(([cat, items]) => (
              <div key={cat} className="mb-4">
                <p className="px-3 pb-1 text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
                  {knowledgeCategoryLabel(cat)}
                </p>
                {items.map((d) => (
                  <button
                    key={d.slug}
                    onClick={() => openDoc(d.slug)}
                    className={cn(
                      "block w-full rounded-lg px-3 py-2 text-left text-sm transition-colors",
                      d.slug === activeSlug
                        ? "bg-accent font-medium text-ink"
                        : "text-muted-foreground hover:bg-accent/50 hover:text-ink",
                    )}
                  >
                    {d.title}
                  </button>
                ))}
              </div>
            ))
          )}
        </aside>

        {/* 正文 */}
        <article className="min-w-0 flex-1 rounded-xl border border-border bg-card p-7 shadow-sm">
          {active === null ? (
            <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
              <BookOpen className="h-4 w-4" />
              选一篇开始读
            </div>
          ) : (
            <>
              <h1 className="font-heading text-2xl font-semibold tracking-tight text-ink">
                {active.title}
              </h1>
              <p className="mt-1.5 text-sm text-muted-foreground">{active.summary}</p>
              {active.tags.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {active.tags.map((t) => (
                    <span
                      key={t}
                      className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              )}

              <hr className="my-6 border-border" />

              {loadingBody || body === null ? (
                <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  读取中…
                </div>
              ) : (
                <div className={PROSE}>
                  <ReactMarkdown remarkPlugins={REMARK}>{body}</ReactMarkdown>
                </div>
              )}

              {/* 转述第三方材料的必须署名(MIT 材料的要求) */}
              {active.attribution && (
                <p className="mt-8 border-t border-border pt-4 text-xs leading-relaxed text-muted-foreground">
                  来源:{active.attribution}
                </p>
              )}
            </>
          )}
        </article>
      </div>
    </div>
  )
}
