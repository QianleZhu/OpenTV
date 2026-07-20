import Image from "next/image"
import Link from "next/link"
import { notFound } from "next/navigation"
import {
  MessagesSquare,
  Workflow,
  BookOpen,
  Plug,
  ArrowUpRight,
  Sparkles,
  Wand2,
} from "lucide-react"
import { prisma } from "@/lib/db"
import { formatRelativeTime, toProjectStatus } from "@/lib/projects"
import { KB_DOCS, MCP_SERVERS } from "@/lib/project-data"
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

  // 项目身份与统计走真实数据(访问权已在 layout 校验);
  // 知识库/MCP 入口的计数仍为演示 mock,与对应子页面保持一致。
  const [project, episodeCount, contentCount, assets] = await Promise.all([
    prisma.project.findFirst({
      where: { id, deletedAt: null },
      select: {
        name: true,
        topic: true,
        cover: true,
        status: true,
        styleTags: true,
        updatedAt: true,
      },
    }),
    prisma.workflowRun.count({ where: { projectId: id, status: "succeeded" } }),
    prisma.contentObject.count({
      where: { projectId: id, deletedAt: null },
    }),
    prisma.asset.findMany({
      where: { projectId: id, deletedAt: null },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: { id: true, kind: true, url: true },
    }),
  ])
  if (!project) notFound()

  const status = toProjectStatus(project.status)
  const base = `/projects/${id}`
  const connected = MCP_SERVERS.filter((m) => m.status === "connected").length

  const entries = [
    { href: `${base}/chat`, label: "Agent 对话", desc: "聊出下一集灵感", icon: MessagesSquare },
    { href: `${base}/workflow`, label: "工作流", desc: "看节点执行成片", icon: Workflow },
    { href: `${base}/knowledge`, label: "知识库", desc: `${KB_DOCS.length} 个资料`, icon: BookOpen },
    { href: `${base}/skills`, label: "技巧库", desc: "提示词与手艺", icon: Wand2 },
    { href: `${base}/mcp`, label: "MCP", desc: `${connected} 个已连接`, icon: Plug },
  ]

  return (
    <div className="mx-auto w-full max-w-5xl px-5 pb-24 pt-6 sm:px-8 lg:pb-12 lg:pt-10">
      {/* header */}
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end">
        <div className="relative aspect-[9/12] w-28 shrink-0 overflow-hidden rounded-xl border border-border sm:w-32">
          <Image src={project.cover || "/placeholder.svg"} alt={project.name} fill className="object-cover" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] text-muted-foreground">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  status === "active" ? "bg-vermilion" : "bg-muted-foreground"
                }`}
              />
              {STATUS_LABEL[status]}
            </span>
            {project.styleTags.map((tag) => (
              <span key={tag} className="rounded-full bg-accent px-2.5 py-0.5 text-[11px] text-foreground/70">
                {tag}
              </span>
            ))}
          </div>
          <h1 className="mt-3 font-heading text-3xl font-semibold tracking-tight text-ink text-balance sm:text-4xl">
            {project.name}
          </h1>
          <p className="mt-2 max-w-xl text-pretty text-foreground/70">
            {project.topic || "还没写简介,先和 Agent 聊聊看。"}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          <PublishButton projectName={project.name} />
          <Link
            href={`${base}/chat`}
            className="inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-paper transition-transform hover:scale-[1.02]"
          >
            <Sparkles className="h-4 w-4" />
            继续创作
          </Link>
        </div>
      </div>

      {/* stats —— 全部从真实表统计 */}
      <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "已成片", value: episodeCount, unit: "集" },
          { label: "内容库", value: contentCount, unit: "项" },
          { label: "资产", value: assets.length, unit: "项" },
          { label: "最近更新", value: formatRelativeTime(project.updatedAt), unit: "" },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <p className="text-xs text-muted-foreground">{s.label}</p>
            <p className="mt-1.5 font-heading text-2xl font-semibold tracking-tight text-ink">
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
              className="group flex items-center gap-4 rounded-xl border border-border bg-card p-5 shadow-sm transition-all hover:border-foreground/20 hover:shadow-md"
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

      {/* recent assets —— 真实资产,空态引导去创作 */}
      <div className="mt-10">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-heading text-lg font-semibold tracking-tight text-ink">最近产出</h2>
          <Link href={`${base}/assets`} className="text-sm text-vermilion hover:underline">
            查看资产库
          </Link>
        </div>
        {assets.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-card/50 px-6 py-10 text-center">
            <p className="text-sm text-muted-foreground">
              还没有产出——去「Agent 对话」聊出第一个灵感,或在「工作流」里跑一次制作。
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
            {assets.map((asset) => (
              <Link
                key={asset.id}
                href={`${base}/assets`}
                className="group relative aspect-[9/16] overflow-hidden rounded-xl border border-border bg-ink"
              >
                {asset.url ? (
                  <Image
                    src={asset.url}
                    alt={asset.kind}
                    fill
                    sizes="160px"
                    className="object-cover opacity-90 transition-all duration-300 group-hover:scale-105 group-hover:opacity-100"
                  />
                ) : (
                  <span className="absolute inset-0 flex items-center justify-center text-xs text-paper/60">
                    {asset.kind}
                  </span>
                )}
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
