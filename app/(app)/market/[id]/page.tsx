"use client"

import { use, useState } from "react"
import Link from "next/link"
import Image from "next/image"
import {
  Star,
  GitFork,
  GitBranch,
  ArrowLeft,
  BookOpen,
  Plug,
  Workflow,
  Palette,
  Layers,
  Check,
  Calendar,
  Share2,
} from "lucide-react"
import {
  getMarketItem,
  relatedItems,
  forkChildren,
  KIND_META,
  type MarketKind,
} from "@/lib/mock/market-data"
import { MarketCard } from "@/components/app/market-card"
import { CloneDialog } from "@/components/app/clone-dialog"

const KIND_ICON: Record<MarketKind, typeof BookOpen> = {
  project: Layers,
  style: Palette,
  knowledge: BookOpen,
  mcp: Plug,
  workflow: Workflow,
}

// 各维度详情里展示的「包含什么」
const KIND_INCLUDES: Record<MarketKind, { label: string; items: string[] }> = {
  project: {
    label: "这条内容线包含",
    items: ["专属 Agent 风格配置", "已切块的知识库", "5 节点成片工作流", "示例成片与文案"],
  },
  style: {
    label: "这个风格预设包含",
    items: ["系统提示词", "Temperature / Top-P 参数", "3 条文风范例", "推荐模型"],
  },
  knowledge: {
    label: "这个知识库包含",
    items: ["已切块的资料文档", "向量索引", "来源标注", "可挂载引用"],
  },
  mcp: {
    label: "这个 MCP 工具包含",
    items: ["工具清单与说明", "连接配置模板", "调用示例", "权限范围"],
  },
  workflow: {
    label: "这个工作流模板包含",
    items: ["节点编排图", "节点间数据契约", "默认参数", "可替换的节点槽位"],
  },
}

export default function MarketDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const item = getMarketItem(id)
  const KindIcon = KIND_ICON[item.kind]
  const related = relatedItems(item)
  const children = forkChildren(item.id)
  const includes = KIND_INCLUDES[item.kind]

  const [starred, setStarred] = useState(false)
  const [stars, setStars] = useState(item.stars)
  const [cloneOpen, setCloneOpen] = useState(false)

  function toggleStar() {
    setStarred((s) => !s)
    setStars((n) => (starred ? n - 1 : n + 1))
  }

  return (
    <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8">
      <Link
        href="/market"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4" />
        返回市场
      </Link>

      {/* header */}
      <div className="mt-5 flex flex-col gap-6 lg:flex-row">
        {item.cover && (
          <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl border border-border lg:w-72 lg:shrink-0">
            <Image src={item.cover || "/placeholder.svg"} alt={item.title} fill className="object-cover" />
          </div>
        )}
        <div className="flex flex-1 flex-col">
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-ink">
            <KindIcon className="h-3.5 w-3.5" />
            {KIND_META[item.kind].label}
          </span>
          <h1 className="mt-3 font-heading text-3xl font-semibold tracking-tight text-ink text-balance">
            {item.title}
          </h1>

          {/* author + lineage */}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="flex h-5 w-5 items-center justify-center overflow-hidden rounded-full bg-accent text-[10px] text-ink">
                {item.author.avatar ? (
                  <Image src={item.author.avatar || "/placeholder.svg"} alt={item.author.name} width={20} height={20} className="h-full w-full object-cover" />
                ) : (
                  item.author.name.slice(0, 1)
                )}
              </span>
              {item.author.handle}
            </span>
            <span className="inline-flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5" />
              更新于 {item.updatedAt}
            </span>
            {item.forkedFrom && (
              <Link
                href={`/market/${item.forkedFrom.id}`}
                className="inline-flex items-center gap-1 text-vermilion hover:underline"
              >
                <GitBranch className="h-3.5 w-3.5" />
                forked from {item.forkedFrom.author}/{item.forkedFrom.title}
              </Link>
            )}
          </div>

          <p className="mt-4 leading-relaxed text-foreground/80 text-pretty">{item.summary}</p>

          {/* actions */}
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <button
              onClick={() => setCloneOpen(true)}
              className="inline-flex items-center gap-2 rounded-full bg-vermilion px-4 py-2 text-sm font-medium text-paper transition-colors hover:bg-vermilion/90"
            >
              <GitFork className="h-4 w-4" />
              Fork {item.forks.toLocaleString()}
            </button>
            <button
              onClick={toggleStar}
              className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm transition-colors ${
                starred
                  ? "border-vermilion bg-vermilion/5 text-vermilion"
                  : "border-border text-ink hover:border-foreground/30"
              }`}
            >
              <Star className={`h-4 w-4 ${starred ? "fill-current" : ""}`} />
              {starred ? "已收藏" : "收藏"} {stars.toLocaleString()}
            </button>
            <button className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-ink">
              <Share2 className="h-4 w-4" />
              分享
            </button>
          </div>
        </div>
      </div>

      {/* body */}
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* includes */}
          <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <h2 className="font-heading text-lg font-semibold tracking-tight text-ink">{includes.label}</h2>
            <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {includes.items.map((it) => (
                <li key={it} className="inline-flex items-center gap-2 text-sm text-foreground/80">
                  <Check className="h-4 w-4 shrink-0 text-sage" />
                  {it}
                </li>
              ))}
            </ul>
            <p className="mt-4 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">
              Fork 后会复制为你自己的副本,可自由修改;原作者保留署名,后续更新由你决定是否同步。
            </p>
          </section>

          {/* tags */}
          <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <h2 className="font-heading text-base font-semibold tracking-tight text-ink">标签</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {item.tags.map((t) => (
                <span key={t} className="rounded-full bg-accent px-3 py-1 text-sm text-foreground/70">
                  #{t}
                </span>
              ))}
            </div>
          </section>

          {/* fork lineage downstream */}
          {children.length > 0 && (
            <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
              <h2 className="inline-flex items-center gap-2 font-heading text-base font-semibold tracking-tight text-ink">
                <GitBranch className="h-4 w-4" />
                基于它的二次创作 ({children.length})
              </h2>
              <div className="mt-3 space-y-2">
                {children.map((c) => (
                  <Link
                    key={c.id}
                    href={`/market/${c.id}`}
                    className="flex items-center justify-between rounded-lg border border-border px-3.5 py-2.5 transition-colors hover:border-foreground/20"
                  >
                    <div>
                      <p className="text-sm text-ink">{c.title}</p>
                      <p className="text-xs text-muted-foreground">{c.author.handle}</p>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Star className="h-3.5 w-3.5" /> {c.stars}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <GitFork className="h-3.5 w-3.5" /> {c.forks}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* sidebar stats */}
        <aside className="space-y-4">
          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <h3 className="text-xs uppercase tracking-wider text-muted-foreground">社区数据</h3>
            <div className="mt-3 space-y-3">
              <Stat icon={Star} label="收藏" value={stars.toLocaleString()} />
              <Stat icon={GitFork} label="Fork" value={item.forks.toLocaleString()} />
              {item.stat && <Stat icon={KindIcon} label="规模" value={item.stat} mono />}
            </div>
          </div>
          {related.length > 0 && (
            <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
              <h3 className="text-xs uppercase tracking-wider text-muted-foreground">
                同类{KIND_META[item.kind].label}
              </h3>
              <div className="mt-3 space-y-2">
                {related.map((r) => (
                  <Link
                    key={r.id}
                    href={`/market/${r.id}`}
                    className="block rounded-lg px-2.5 py-2 transition-colors hover:bg-accent"
                  >
                    <p className="text-sm text-ink">{r.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {r.author.handle} · {r.stars.toLocaleString()} 收藏
                    </p>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>

      {related.length > 0 && (
        <div className="mt-10">
          <h2 className="font-heading text-xl font-semibold tracking-tight text-ink">你可能也想看</h2>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {related.map((r) => (
              <MarketCard key={r.id} item={r} />
            ))}
          </div>
        </div>
      )}

      <CloneDialog item={item} open={cloneOpen} onClose={() => setCloneOpen(false)} />
    </div>
  )
}

function Stat({
  icon: Icon,
  label,
  value,
  mono,
}: {
  icon: typeof Star
  label: string
  value: string
  mono?: boolean
}) {
  return (
    <div className="flex items-center justify-between">
      <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
        <Icon className="h-4 w-4" />
        {label}
      </span>
      <span className={`text-sm text-ink ${mono ? "font-mono text-xs" : ""}`}>{value}</span>
    </div>
  )
}
