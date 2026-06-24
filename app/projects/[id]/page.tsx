import Image from "next/image"
import Link from "next/link"
import {
  MessagesSquare,
  Workflow,
  BookOpen,
  Plug,
  FolderOpen,
  ArrowUpRight,
  Sparkles,
} from "lucide-react"
import { getProject, ASSETS, KB_DOCS, MCP_SERVERS } from "@/lib/project-data"
import { PublishButton } from "@/components/project/publish-button"

const STATUS_LABEL: Record<string, string> = {
  active: "进行中",
  draft: "草稿",
  paused: "已暂停",
}

export default async function ProjectOverview({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const p = getProject(id)
  const base = `/projects/${id}`
  const connected = MCP_SERVERS.filter((m) => m.status === "connected").length

  const entries = [
    { href: `${base}/chat`, label: "Agent 对话", desc: "聊出下一集灵感", icon: MessagesSquare },
    { href: `${base}/workflow`, label: "工作流", desc: "看节点执行成片", icon: Workflow },
    { href: `${base}/knowledge`, label: "知识库", desc: `${KB_DOCS.length} 个资料`, icon: BookOpen },
    { href: `${base}/mcp`, label: "MCP", desc: `${connected} 个已连接`, icon: Plug },
  ]

  return (
    <div className="mx-auto w-full max-w-5xl px-5 pb-24 pt-6 sm:px-8 lg:pb-12 lg:pt-10">
      {/* header */}
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end">
        <div className="relative aspect-[9/12] w-28 shrink-0 overflow-hidden rounded-2xl border border-border sm:w-32">
          <Image src={p.cover || "/placeholder.svg"} alt={p.name} fill className="object-cover" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] text-muted-foreground">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  p.status === "active" ? "bg-vermilion" : "bg-muted-foreground"
                }`}
              />
              {STATUS_LABEL[p.status]}
            </span>
            {p.vibe.map((v) => (
              <span key={v} className="rounded-full bg-accent px-2.5 py-0.5 text-[11px] text-foreground/70">
                {v}
              </span>
            ))}
          </div>
          <h1 className="mt-3 font-heading text-3xl font-medium tracking-tight text-ink text-balance sm:text-4xl">
            {p.name}
          </h1>
          <p className="mt-2 max-w-xl text-pretty text-foreground/70">{p.topic}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          <PublishButton projectName={p.name} />
          <Link
            href={`${base}/chat`}
            className="inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-paper transition-transform hover:scale-[1.02]"
          >
            <Sparkles className="h-4 w-4" />
            继续创作
          </Link>
        </div>
      </div>

      {/* stats */}
      <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "已成片", value: p.episodes, unit: "集" },
          { label: "草稿灵感", value: p.drafts, unit: "条" },
          { label: "资产", value: ASSETS.length, unit: "项" },
          { label: "最近更新", value: p.updatedAt, unit: "" },
        ].map((s) => (
          <div key={s.label} className="rounded-2xl border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">{s.label}</p>
            <p className="mt-1.5 font-heading text-2xl font-medium text-ink">
              {s.value}
              {s.unit && <span className="ml-1 text-sm text-muted-foreground">{s.unit}</span>}
            </p>
          </div>
        ))}
      </div>

      {/* entries */}
      <div className="mt-8 grid gap-3 sm:grid-cols-2">
        {entries.map((e) => {
          const Icon = e.icon
          return (
            <Link
              key={e.href}
              href={e.href}
              className="group flex items-center gap-4 rounded-2xl border border-border bg-card p-5 transition-colors hover:border-vermilion/40"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-ink">
                <Icon className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink">{e.label}</p>
                <p className="text-sm text-muted-foreground">{e.desc}</p>
              </div>
              <ArrowUpRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </Link>
          )
        })}
      </div>

      {/* recent assets */}
      <div className="mt-10">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-heading text-lg font-medium text-ink">最近产出</h2>
          <Link href={`${base}/assets`} className="text-sm text-vermilion hover:underline">
            查看资产库
          </Link>
        </div>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
          {ASSETS.filter((a) => a.cover)
            .slice(0, 6)
            .map((a) => (
              <Link
                key={a.id}
                href={`${base}/assets`}
                className="group relative aspect-[9/16] overflow-hidden rounded-xl border border-border bg-ink"
              >
                <Image
                  src={a.cover || "/placeholder.svg"}
                  alt={a.title}
                  fill
                  sizes="160px"
                  className="object-cover opacity-90 transition-all duration-300 group-hover:scale-105 group-hover:opacity-100"
                />
                <span className="absolute left-1.5 top-1.5 rounded bg-ink/60 px-1.5 py-0.5 text-[9px] text-paper backdrop-blur">
                  {a.ep}
                </span>
              </Link>
            ))}
        </div>
      </div>
    </div>
  )
}
