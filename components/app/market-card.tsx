import Link from "next/link"
import Image from "next/image"
import { Star, GitFork, BookOpen, Plug, Workflow, Palette, Layers, GitBranch } from "lucide-react"
import { KIND_META, type MarketItem, type MarketKind } from "@/lib/mock/market-data"

const KIND_ICON: Record<MarketKind, typeof BookOpen> = {
  project: Layers,
  style: Palette,
  knowledge: BookOpen,
  mcp: Plug,
  workflow: Workflow,
}

function num(n: number) {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)
}

export function MarketCard({ item }: { item: MarketItem }) {
  const KindIcon = KIND_ICON[item.kind]
  return (
    <Link
      href={`/market/${item.id}`}
      className="group flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm transition-all hover:border-foreground/20 hover:shadow-md"
    >
      {item.cover ? (
        <div className="relative aspect-[16/10] overflow-hidden">
          <Image
            src={item.cover || "/placeholder.svg"}
            alt={item.title}
            fill
            className="object-cover transition-transform duration-500 group-hover:scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-ink/40 to-transparent" />
          <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-paper/90 px-2 py-0.5 text-[11px] font-medium text-ink backdrop-blur">
            <KindIcon className="h-3 w-3" />
            {KIND_META[item.kind].label}
          </span>
        </div>
      ) : (
        <div className="flex items-center justify-between border-b border-border px-4 pt-4">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-ink">
            <KindIcon className="h-3.5 w-3.5" />
            {KIND_META[item.kind].label}
          </span>
          {item.stat && <span className="font-mono text-[11px] text-muted-foreground">{item.stat}</span>}
        </div>
      )}

      <div className="flex flex-1 flex-col p-4">
        <h3 className="font-heading text-base font-semibold tracking-tight text-ink">{item.title}</h3>
        <p className="mt-1.5 line-clamp-2 flex-1 text-sm leading-relaxed text-muted-foreground">{item.summary}</p>

        {item.forkedFrom && (
          <p className="mt-2 inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <GitBranch className="h-3 w-3" />
            fork 自 <span className="text-foreground/80">{item.forkedFrom.title}</span>
          </p>
        )}

        <div className="mt-3 flex flex-wrap gap-1.5">
          {item.tags.map((t) => (
            <span key={t} className="rounded-full bg-accent px-2 py-0.5 text-[11px] text-foreground/70">
              {t}
            </span>
          ))}
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center overflow-hidden rounded-full bg-accent text-[10px] font-medium text-ink">
              {item.author.avatar ? (
                <Image src={item.author.avatar || "/placeholder.svg"} alt={item.author.name} width={24} height={24} className="h-full w-full object-cover" />
              ) : (
                item.author.name.slice(0, 1)
              )}
            </span>
            <span className="text-xs text-muted-foreground">{item.author.handle}</span>
          </div>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Star className="h-3.5 w-3.5" /> {num(item.stars)}
            </span>
            <span className="inline-flex items-center gap-1">
              <GitFork className="h-3.5 w-3.5" /> {num(item.forks)}
            </span>
          </div>
        </div>
      </div>
    </Link>
  )
}
