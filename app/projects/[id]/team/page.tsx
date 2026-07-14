"use client"

import { use, useState } from "react"
import Image from "next/image"
import {
  Users,
  Lock,
  UserPlus,
  Crown,
  Shield,
  Pencil,
  Eye,
  BookOpen,
  Plug,
  FolderOpen,
  Bot,
  Check,
  Copy,
  X,
} from "lucide-react"
import {
  MEMBERS,
  ROLE_LABEL,
  KB_DOCS,
  MCP_SERVERS,
  ASSETS,
  getProject,
  type MemberRole,
} from "@/lib/project-data"

const ROLE_ICON: Record<MemberRole, typeof Crown> = {
  owner: Crown,
  admin: Shield,
  editor: Pencil,
  viewer: Eye,
}

export default function TeamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const project = getProject(id)
  const [invite, setInvite] = useState(false)

  const sharedKb = KB_DOCS.filter((k) => k.scope === "shared").length
  const sharedMcp = MCP_SERVERS.filter((m) => m.scope === "shared").length
  const sharedAssets = ASSETS.length // 素材默认团队可见

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-8 sm:py-10">
      {/* header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">团队协作</p>
          <h1 className="mt-2 font-heading text-3xl font-semibold tracking-tight text-ink">{project.name} · 团队</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            多人共同运营这条内容线。资料、工具、素材团队共享,每个人的 Agent 独立产出、互不干扰。
          </p>
        </div>
        <button
          onClick={() => setInvite(true)}
          className="inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm text-paper transition-colors hover:bg-ink/90"
        >
          <UserPlus className="h-4 w-4" />
          邀请成员
        </button>
      </div>

      {/* shared vs private boundary */}
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
          <div className="flex items-center gap-2 text-ink">
            <Users className="h-4 w-4" />
            <h2 className="font-heading text-base font-semibold tracking-tight">团队共享</h2>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
            所有成员都能看到与使用,改动对全队生效。
          </p>
          <div className="mt-4 space-y-2.5">
            <SharedRow icon={BookOpen} label="知识库" value={`${sharedKb} 篇共享文档`} />
            <SharedRow icon={Plug} label="MCP 工具" value={`${sharedMcp} 个共享连接`} />
            <SharedRow icon={FolderOpen} label="素材库" value={`${sharedAssets} 个产出资产`} />
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
          <div className="flex items-center gap-2 text-ink">
            <Lock className="h-4 w-4" />
            <h2 className="font-heading text-base font-semibold tracking-tight">成员独享</h2>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
            只属于该成员,别人看不到、改不了,确保每个人的产出可区分。
          </p>
          <div className="mt-4 space-y-2.5">
            <SharedRow icon={Bot} label="Agent 配置" value="提示词 / 参数 / 引用各自独立" privateScope />
            <SharedRow icon={BookOpen} label="私有资料" value="可标记为独享,不入团队库" privateScope />
            <SharedRow icon={FolderOpen} label="草稿产出" value="未发布前归个人所有" privateScope />
          </div>
        </div>
      </div>

      {/* members */}
      <div className="mt-10">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-heading text-lg font-semibold tracking-tight text-ink">成员 · {MEMBERS.length}</h2>
          <span className="text-xs text-muted-foreground">每位成员的 Agent 独立运行</span>
        </div>
        <div className="space-y-3">
          {MEMBERS.map((m) => {
            const RoleIcon = ROLE_ICON[m.role]
            return (
              <div
                key={m.id}
                className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-card p-4 shadow-sm"
              >
                {/* avatar + name */}
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div className="relative">
                    <span className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full bg-accent text-sm font-medium text-ink">
                      {m.avatar ? (
                        <Image src={m.avatar || "/placeholder.svg"} alt={m.name} width={44} height={44} className="h-full w-full object-cover" />
                      ) : (
                        m.name.slice(0, 1)
                      )}
                    </span>
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card ${
                        m.online ? "bg-emerald-500" : "bg-muted-foreground/40"
                      }`}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium text-ink">{m.name}</span>
                      <span className="truncate text-xs text-muted-foreground">{m.handle}</span>
                    </div>
                    <p className="text-xs text-muted-foreground">{m.joinedAt}</p>
                  </div>
                </div>

                {/* private agent summary */}
                <div className="flex items-center gap-2 rounded-xl border border-border bg-background/60 px-3 py-2">
                  <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <div className="text-xs">
                    {m.agent.episodes > 0 ? (
                      <>
                        <span className="font-mono text-ink">{m.agent.model}</span>
                        <span className="text-muted-foreground">
                          {" · "}T {m.agent.temperature} · 产出 {m.agent.episodes} 集
                        </span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">只读成员 · 未配置 Agent</span>
                    )}
                  </div>
                </div>

                {/* role */}
                <div className="flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5">
                  <RoleIcon className={`h-3.5 w-3.5 ${m.role === "owner" ? "text-ink" : "text-muted-foreground"}`} />
                  <span className="text-xs text-ink">{ROLE_LABEL[m.role]}</span>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {invite && <InviteDialog onClose={() => setInvite(false)} />}
    </div>
  )
}

function SharedRow({
  icon: Icon,
  label,
  value,
  privateScope,
}: {
  icon: typeof BookOpen
  label: string
  value: string
  privateScope?: boolean
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-background/60 px-3 py-2.5">
      <span
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
          privateScope ? "bg-muted text-muted-foreground" : "bg-accent text-ink"
        }`}
      >
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink">{label}</p>
        <p className="truncate text-xs text-muted-foreground">{value}</p>
      </div>
    </div>
  )
}

function InviteDialog({ onClose }: { onClose: () => void }) {
  const [role, setRole] = useState<MemberRole>("editor")
  const [copied, setCopied] = useState(false)
  const roles: MemberRole[] = ["admin", "editor", "viewer"]

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-ink/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="font-heading text-lg font-semibold tracking-tight text-ink">邀请成员</h3>
          <button onClick={onClose} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-ink" aria-label="关闭">
            <X className="h-5 w-5" />
          </button>
        </div>

        <label className="mt-5 block text-sm font-medium text-ink">邮箱或用户名</label>
        <input
          placeholder="name@example.com 或 @handle"
          className="mt-2 w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm text-ink outline-none focus:border-vermilion"
        />

        <p className="mt-5 text-sm font-medium text-ink">角色</p>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {roles.map((r) => (
            <button
              key={r}
              onClick={() => setRole(r)}
              className={`rounded-lg border px-3 py-2 text-sm transition-colors ${
                role === r ? "border-vermilion bg-vermilion/5 text-ink" : "border-border text-muted-foreground hover:text-ink"
              }`}
            >
              {ROLE_LABEL[r]}
            </button>
          ))}
        </div>

        <div className="mt-5 flex items-center gap-2 rounded-lg border border-dashed border-border bg-background/60 px-3 py-2.5">
          <span className="flex-1 truncate font-mono text-xs text-muted-foreground">
            inspira.app/invite/sanguo-7f3a9
          </span>
          <button
            onClick={() => {
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            }}
            className="inline-flex items-center gap-1 rounded-md bg-ink px-2.5 py-1.5 text-xs text-paper"
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            {copied ? "已复制" : "复制链接"}
          </button>
        </div>

        <button
          onClick={onClose}
          className="mt-6 w-full rounded-lg bg-ink py-2.5 text-sm text-paper transition-colors hover:bg-ink/90"
        >
          发送邀请
        </button>
      </div>
    </div>
  )
}
