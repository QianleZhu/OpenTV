"use client"

import { use, useState } from "react"
import Image from "next/image"
import { Film, ImageIcon, AudioLines, FileText, Play, Download } from "lucide-react"
import { ASSETS, type Asset, type AssetType } from "@/lib/project-data"

const filters: { key: AssetType | "all"; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "video", label: "成片" },
  { key: "image", label: "图片" },
  { key: "audio", label: "配音" },
  { key: "script", label: "文案" },
]

const typeIcon: Record<AssetType, React.ComponentType<{ className?: string }>> = {
  video: Film,
  image: ImageIcon,
  audio: AudioLines,
  script: FileText,
}

export default function AssetsPage({ params }: { params: Promise<{ id: string }> }) {
  use(params)
  const [filter, setFilter] = useState<AssetType | "all">("all")
  const assets = filter === "all" ? ASSETS : ASSETS.filter((a) => a.type === filter)

  return (
    <div className="mx-auto w-full max-w-5xl px-5 pb-24 pt-6 sm:px-8 lg:pt-10">
      <div>
        <h1 className="font-heading text-2xl font-medium tracking-tight text-ink sm:text-3xl">资产库</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          这条线产出的所有成片、画面、配音与文案,都汇总在这里,随时取用、复用。
        </p>
      </div>

      {/* filters */}
      <div className="mt-6 flex flex-wrap gap-2">
        {filters.map((f) => {
          const active = filter === f.key
          const count = f.key === "all" ? ASSETS.length : ASSETS.filter((a) => a.type === f.key).length
          return (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`rounded-full px-4 py-1.5 text-sm transition-colors ${
                active ? "bg-ink text-paper" : "border border-border text-muted-foreground hover:text-ink"
              }`}
            >
              {f.label} <span className="ml-1 opacity-60">{count}</span>
            </button>
          )
        })}
      </div>

      {/* grid */}
      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {assets.map((a) => (
          <AssetCard key={a.id} asset={a} />
        ))}
      </div>
    </div>
  )
}

function AssetCard({ asset }: { asset: Asset }) {
  const Icon = typeIcon[asset.type]
  const hasCover = Boolean(asset.cover)

  return (
    <div className="group overflow-hidden rounded-2xl border border-border bg-card transition-colors hover:border-vermilion/40">
      <div className="relative aspect-[9/12] overflow-hidden bg-ink">
        {hasCover ? (
          <Image
            src={asset.cover || "/placeholder.svg"}
            alt={asset.title}
            fill
            sizes="(max-width: 768px) 50vw, 25vw"
            className="object-cover opacity-90 transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full items-center justify-center bg-accent">
            <Icon className="h-8 w-8 text-muted-foreground" />
          </div>
        )}
        <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md bg-ink/60 px-1.5 py-0.5 text-[10px] text-paper backdrop-blur">
          <Icon className="h-3 w-3" /> {asset.ep}
        </span>
        {asset.type === "video" && (
          <span className="absolute left-1/2 top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-paper/90 text-ink opacity-0 transition-opacity group-hover:opacity-100">
            <Play className="h-5 w-5 translate-x-0.5 fill-current" />
          </span>
        )}
        <button
          aria-label="下载"
          className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-ink/50 text-paper opacity-0 backdrop-blur transition-opacity group-hover:opacity-100"
        >
          <Download className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="p-3">
        <p className="truncate text-sm font-medium text-ink">{asset.title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {asset.meta} · {asset.createdAt}
        </p>
      </div>
    </div>
  )
}
