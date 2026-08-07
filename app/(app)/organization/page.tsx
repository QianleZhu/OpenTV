"use client"

// 工作区(组织)管理页:成员 + 邀请链接。
//
// 第一版是**全有全无**:进了工作区就能访问其中的全部项目与技巧库
// (守卫在 lib/projects/access.ts,判的是组织成员资格)。所以角色目前只约束
// 「对工作区本身的管理动作」,不约束「能看哪些项目」——页面上要把这点说清楚,
// 免得有人以为把某人设成「成员」就能限制他看某个项目。
//
// 邀请走**链接**不走邮件:建一条链接分享出去,谁拿到谁能加入。
// 链接只能把人加进工作区,**不能让人注册账号**(注册照旧要邀请码)。

import { useCallback, useEffect, useState } from "react"
import {
  Check,
  Copy,
  Link2,
  Loader2,
  LogOut,
  Plus,
  Shield,
  Trash2,
  Users,
  X,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { useToast } from "@/components/ui/toast"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { ORG_ROLES, ROLE_META, type OrgRole } from "@/lib/organization/roles"

type Member = {
  id: string
  userId: string
  role: OrgRole
  name: string | null
  email: string
  image: string | null
  joinedAt: string
  isSelf: boolean
}

type InviteLink = {
  id: string
  code: string
  role: OrgRole
  expiresAt: string | null
  maxUses: number | null
  usedCount: number
  revokedAt: string | null
  createdAt: string
  createdByName: string | null
  active: boolean
}

const EXPIRY_OPTIONS = [
  { days: 1, label: "1 天" },
  { days: 7, label: "7 天" },
  { days: 30, label: "30 天" },
]

export default function OrganizationPage() {
  const toast = useToast()
  const { confirm, dialog } = useConfirm()
  const [members, setMembers] = useState<Member[] | null>(null)
  const [myRole, setMyRole] = useState<OrgRole>("member")
  const [links, setLinks] = useState<InviteLink[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const [newRole, setNewRole] = useState<OrgRole>("member")
  const [newExpiry, setNewExpiry] = useState(7)

  const canManage = myRole === "owner" || myRole === "admin"

  const load = useCallback(async () => {
    const res = await fetch("/api/organization/members", { cache: "no-store" })
    const data = (await res.json().catch(() => null)) as
      | { members?: Member[]; myRole?: OrgRole; error?: string }
      | null
    if (!res.ok || !data?.members) {
      toast(data?.error ?? "读取成员失败", "error")
      return
    }
    setMembers(data.members)
    setMyRole(data.myRole ?? "member")

    // 链接列表只有管理者能读,普通成员跳过(接口会 403,不必去撞)
    if (data.myRole === "owner" || data.myRole === "admin") {
      const lr = await fetch("/api/organization/invite-links", { cache: "no-store" })
      const ld = (await lr.json().catch(() => null)) as { links?: InviteLink[] } | null
      if (lr.ok && ld?.links) setLinks(ld.links)
    } else {
      setLinks([])
    }
  }, [toast])

  useEffect(() => {
    const t = setTimeout(() => void load(), 0) // 异步首载,避免 effect 内同步 setState
    return () => clearTimeout(t)
  }, [load])

  async function createLink() {
    setBusy(true)
    const res = await fetch("/api/organization/invite-links", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role: newRole, expiryDays: newExpiry }),
    })
    const data = (await res.json().catch(() => null)) as { link?: InviteLink; error?: string } | null
    setBusy(false)
    if (!res.ok || !data?.link) return toast(data?.error ?? "创建失败", "error")
    setLinks((prev) => [data.link!, ...(prev ?? [])])
    await copyLink(data.link.code)
    toast("邀请链接已创建并复制", "success")
  }

  async function copyLink(code: string) {
    const url = `${window.location.origin}/organization/invite/${code}`
    try {
      await navigator.clipboard.writeText(url)
      setCopied(code)
      setTimeout(() => setCopied(null), 1600)
    } catch {
      // 剪贴板在非 HTTPS 下不可用:把链接摊出来让用户手动选
      toast("复制失败,请手动复制", "error", { description: url })
    }
  }

  async function revokeLink(link: InviteLink) {
    const ok = await confirm({
      title: "撤销这条邀请链接?",
      message: "撤销后这条链接立刻失效,已经加入的成员不受影响。",
      confirmText: "撤销",
      danger: true,
    })
    if (!ok) return
    const res = await fetch(`/api/organization/invite-links?id=${link.id}`, { method: "DELETE" })
    if (!res.ok) return toast("撤销失败", "error")
    setLinks((prev) => prev?.map((l) => (l.id === link.id ? { ...l, active: false, revokedAt: new Date().toISOString() } : l)) ?? null)
    toast("已撤销")
  }

  async function changeRole(m: Member, role: OrgRole) {
    const res = await fetch("/api/organization/members", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId: m.userId, role }),
    })
    const data = (await res.json().catch(() => null)) as { error?: string } | null
    if (!res.ok) return toast(data?.error ?? "调整失败", "error")
    await load()
    toast(`已将 ${m.name || m.email} 设为${ROLE_META[role].label}`)
  }

  async function removeMember(m: Member) {
    const ok = await confirm({
      title: `移除 ${m.name || m.email}?`,
      message: "他将失去这个工作区里所有项目与技巧的访问权限。已产出的内容不会删除。",
      confirmText: "移除",
      danger: true,
    })
    if (!ok) return
    const res = await fetch(`/api/organization/members?userId=${m.userId}`, { method: "DELETE" })
    const data = (await res.json().catch(() => null)) as { error?: string } | null
    if (!res.ok) return toast(data?.error ?? "移除失败", "error")
    await load()
    toast("已移除")
  }

  async function leave() {
    const ok = await confirm({
      title: "退出这个工作区?",
      message: "退出后你将无法访问其中的项目与技巧。需要重新被邀请才能回来。",
      confirmText: "退出",
      danger: true,
    })
    if (!ok) return
    const res = await fetch("/api/organization/members?self=1", { method: "DELETE" })
    const data = (await res.json().catch(() => null)) as { error?: string } | null
    if (!res.ok) return toast(data?.error ?? "退出失败", "error")
    window.location.assign("/workspace")
  }

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-6">
        <h2 className="font-heading text-3xl font-semibold tracking-tight text-ink">工作区</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          邀请他人加入后，他能访问这个工作区里的<strong className="font-medium text-ink">全部项目与技巧库</strong>。
          角色目前只决定谁能管理成员，不限制看哪些项目。
        </p>
      </div>

      {/* 成员 */}
      <section className="mb-6 overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <header className="flex items-center gap-2 border-b border-border px-5 py-3.5">
          <Users className="h-4 w-4 text-muted-foreground" />
          <h3 className="font-heading text-base font-semibold tracking-tight text-ink">成员</h3>
          {members && <span className="text-sm text-muted-foreground">{members.length}</span>}
        </header>

        {members === null ? (
          <div className="flex items-center gap-2 px-5 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            读取中…
          </div>
        ) : (
          members.map((m) => (
            <div key={m.id} className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-3.5 last:border-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={m.image || "/placeholder-user.jpg"}
                alt=""
                className="h-9 w-9 shrink-0 rounded-full border border-border object-cover"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">
                  {m.name || m.email.split("@")[0]}
                  {m.isSelf && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(你)</span>}
                </p>
                <p className="truncate text-xs text-muted-foreground">{m.email}</p>
              </div>

              <RoleBadge role={m.role} />

              {canManage && !m.isSelf && (
                <div className="flex items-center gap-1">
                  <select
                    value={m.role}
                    onChange={(e) => void changeRole(m, e.target.value as OrgRole)}
                    className="rounded-lg border border-border bg-background px-2 py-1 text-xs text-ink outline-none focus:border-foreground"
                    aria-label="调整角色"
                  >
                    {ORG_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_META[r].label}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() => void removeMember(m)}
                    title="移除成员"
                    className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </section>

      {/* 邀请链接 */}
      {canManage && (
        <section className="mb-6 overflow-hidden rounded-xl border border-border bg-card shadow-sm">
          <header className="flex items-center gap-2 border-b border-border px-5 py-3.5">
            <Link2 className="h-4 w-4 text-muted-foreground" />
            <h3 className="font-heading text-base font-semibold tracking-tight text-ink">邀请链接</h3>
          </header>

          <div className="flex flex-wrap items-end gap-3 border-b border-border px-5 py-4">
            <label className="text-xs text-muted-foreground">
              加入后的角色
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as OrgRole)}
                className="mt-1 block rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm text-ink outline-none focus:border-foreground"
              >
                {/* owner 不在列:一条链接可能被转发到任何地方,不该多出一个能解散工作区的人 */}
                {ORG_ROLES.filter((r) => r !== "owner").map((r) => (
                  <option key={r} value={r}>
                    {ROLE_META[r].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-muted-foreground">
              有效期
              <select
                value={newExpiry}
                onChange={(e) => setNewExpiry(Number(e.target.value))}
                className="mt-1 block rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm text-ink outline-none focus:border-foreground"
              >
                {EXPIRY_OPTIONS.map((o) => (
                  <option key={o.days} value={o.days}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              onClick={() => void createLink()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              新建链接
            </button>
            <p className="w-full text-[11px] leading-relaxed text-muted-foreground">
              链接只能把人加进工作区，<strong className="font-medium text-ink">不能让人注册账号</strong>——
              没有账号的人点开后需要先登录/注册。
            </p>
          </div>

          {links === null ? (
            <div className="px-5 py-6 text-sm text-muted-foreground">读取中…</div>
          ) : links.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-muted-foreground">
              还没有邀请链接。新建一条，分享给要加入的人。
            </div>
          ) : (
            links.map((l) => (
              <div key={l.id} className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-3 last:border-0">
                <code
                  className={cn(
                    "min-w-0 flex-1 truncate rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-xs",
                    l.active ? "text-ink" : "text-muted-foreground/60 line-through",
                  )}
                >
                  /organization/invite/{l.code}
                </code>
                <RoleBadge role={l.role} />
                <span className="text-[11px] text-muted-foreground">
                  已用 {l.usedCount}
                  {l.maxUses != null && ` / ${l.maxUses}`}
                  {l.expiresAt && ` · ${new Date(l.expiresAt).toLocaleDateString("zh-CN")} 到期`}
                </span>
                {l.active ? (
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => void copyLink(l.code)}
                      title="复制链接"
                      className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
                    >
                      {copied === l.code ? <Check className="h-3.5 w-3.5 text-sage" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      onClick={() => void revokeLink(l)}
                      title="撤销"
                      className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <span className="text-[11px] text-muted-foreground">
                    {l.revokedAt ? "已撤销" : "已失效"}
                  </span>
                )}
              </div>
            ))
          )}
        </section>
      )}

      {/* 退出 */}
      <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
        <h3 className="font-heading text-base font-semibold tracking-tight text-ink">退出工作区</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          退出后无法访问其中的项目与技巧，需要重新被邀请。
          {myRole === "owner" && "作为拥有者，你需要先指定另一位拥有者。"}
        </p>
        <button
          onClick={() => void leave()}
          className="mt-3 inline-flex items-center gap-2 rounded-full border border-destructive/30 bg-destructive/[0.07] px-4 py-2 text-sm font-medium text-destructive transition-colors hover:border-destructive/50 hover:bg-destructive/15"
        >
          <LogOut className="h-4 w-4" />
          退出工作区
        </button>
      </section>

      {dialog}
    </div>
  )
}

function RoleBadge({ role }: { role: OrgRole }) {
  const meta = ROLE_META[role]
  return (
    <span
      title={meta.hint}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
        role === "owner"
          ? "bg-vermilion/10 text-vermilion"
          : role === "admin"
            ? "bg-sage/12 text-sage"
            : "bg-muted text-muted-foreground",
      )}
    >
      {role !== "member" && <Shield className="h-3 w-3" />}
      {meta.label}
    </span>
  )
}
