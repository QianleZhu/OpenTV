"use client"

import { useState } from "react"
import { Search, Compass, TrendingUp, Sparkles, GitFork, Star } from "lucide-react"
import { MARKET_ITEMS, KIND_META, type MarketKind } from "@/lib/market-data"
import { MarketCard } from "@/components/app/market-card"

type Filter = "all" | MarketKind
type Sort = "hot" | "forks" | "new"

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "project", label: KIND_META.project.label },
  { id: "style", label: KIND_META.style.label },
  { id: "knowledge", label: KIND_META.knowledge.label },
  { id: "mcp", label: KIND_META.mcp.label },
  { id: "workflow", label: KIND_META.workflow.label },
]

const SORTS: { id: Sort; label: string; icon: typeof TrendingUp }[] = [
  { id: "hot", label: "最热", icon: TrendingUp },
  { id: "forks", label: "最多 fork", icon: GitFork },
  { id: "new", label: "最新", icon: Sparkles },
]

export default function MarketPage() {
  const [filter, setFilter] = useState<Filter>("all")
  const [sort, setSort] = useState<Sort>("hot")
  const [q, setQ] = useState("")

  let items = MARKET_ITEMS.filter(
    (m) =>
      (filter === "all" || m.kind === filter) &&
      (m.title.toLowerCase().includes(q.toLowerCase()) ||
        m.summary.toLowerCase().includes(q.toLowerCase()) ||
        m.tags.some((t) => t.toLowerCase().includes(q.toLowerCase()))),
  )
  items =
    sort === "hot"
      ? [...items].sort((a, b) => b.stars - a.stars)
      : sort === "forks"
        ? [...items].sort((a, b) => b.forks - a.forks)
        : [...items]

  const totalStars = MARKET_ITEMS.reduce((s, m) => s + m.stars, 0)
  const totalForks = MARKET_ITEMS.reduce((s, m) => s + m.forks, 0)

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
      {/* header */}
      <div className="flex flex-col gap-5 border-b border-border pb-7 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground">
            <Compass className="h-3.5 w-3.5 text-vermilion" />
            开源共享社区
          </span>
          <h1 className="mt-4 font-heading text-3xl font-medium tracking-tight text-ink text-balance sm:text-4xl">
            发现、fork、再创作
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-foreground/70 text-pretty">
            把整条内容线、风格、知识库、MCP 或工作流分享出来,也能 fork 别人的作品接着做。每次克隆都会标注来源。
          </p>
        </div>
        <div className="flex gap-6 sm:flex-col sm:items-end sm:gap-1">
          <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <Star className="h-4 w-4 text-vermilion" />
            <span className="font-mono text-ink">{totalStars.toLocaleString()}</span> 收藏
          </div>
          <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <GitFork className="h-4 w-4" />
            <span className="font-mono text-ink">{totalForks.toLocaleString()}</span> 次 fork
          </div>
        </div>
      </div>

      {/* controls */}
      <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`rounded-full border px-3.5 py-1.5 text-sm transition-colors ${
                filter === f.id
                  ? "border-vermilion bg-vermilion text-paper"
                  : "border-border text-muted-foreground hover:border-foreground/30 hover:text-ink"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <div className="flex flex-1 items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 lg:w-56 lg:flex-none">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜索作品、标签…"
              className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-muted-foreground"
            />
          </div>
          <div className="flex rounded-full border border-border bg-card p-0.5">
            {SORTS.map((s) => {
              const Icon = s.icon
              return (
                <button
                  key={s.id}
                  onClick={() => setSort(s.id)}
                  title={s.label}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-colors ${
                    sort === s.id ? "bg-ink text-paper" : "text-muted-foreground hover:text-ink"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{s.label}</span>
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* current kind description */}
      {filter !== "all" && (
        <p className="mt-5 text-sm text-muted-foreground">{KIND_META[filter].desc}</p>
      )}

      {/* grid */}
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <MarketCard key={item.id} item={item} />
        ))}
      </div>

      {items.length === 0 && (
        <div className="mt-16 text-center text-sm text-muted-foreground">没有匹配的作品,换个关键词试试。</div>
      )}
    </div>
  )
}
