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
//
// **同时只有一条有效链接**:多条并存时没人说得清哪条发给了谁,想收回某个人的
// 入口只能挨条试;历史链接列出来也只会把页面占满。旧行在库里留痕但不展示。

import { useCallback, useEffect, useState } from "react"
import {
  Check,
  Copy,
  Link2,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  Users,
  X,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { useToast } from "@/components/ui/toast"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { Select } from "@/components/ui/select"
import { UserAvatar } from "@/components/auth/user-avatar"
import { ORG_ROLES, ROLE_META, assignableByLink, type OrgRole } from "@/lib/organization/roles"

/// 调整成员角色时能选哪些。管理员选不到「拥有者」——那个动作服务端必拒
/// (只有拥有者能任免拥有者),摆一个点了必然失败的选项就是在骗用户
function roleOptions(myRole: OrgRole) {
  const usable = myRole === "owner" ? ORG_ROLES : ORG_ROLES.filter((r) => r !== "owner")
  return usable.map((r) => ({ value: r, label: ROLE_META[r].label }))
}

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
  // 一个工作区同时只有一条有效链接:undefined = 还没读到,null = 目前没有
  const [link, setLink] = useState<InviteLink | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [newRole, setNewRole] = useState<OrgRole>("member")
  const [newExpiry, setNewExpiry] = useState(7)
  // 服务端渲染时没有 window,拿不到域名;先留空,挂载后补上
  const [origin, setOrigin] = useState("")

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

    // 邀请链接只有管理者能读,普通成员跳过(接口会 403,不必去撞)
    if (data.myRole === "owner" || data.myRole === "admin") {
      const lr = await fetch("/api/organization/invite-links", { cache: "no-store" })
      const ld = (await lr.json().catch(() => null)) as { link?: InviteLink | null } | null
      if (lr.ok) setLink(ld?.link ?? null)
    } else {
      setLink(null)
    }
  }, [toast])

  useEffect(() => {
    const t = setTimeout(() => {
      setOrigin(window.location.origin)
      void load()
    }, 0) // 异步首载,避免 effect 内同步 setState
    return () => clearTimeout(t)
  }, [load])

  async function createLink() {
    // 换新链接 = 旧链接立刻作废。已经把旧链接发出去的人会突然进不来,得先说清楚
    if (link) {
      const ok = await confirm({
        title: "重新生成邀请链接?",
        message: "同时只能有一条有效链接。生成新的之后，旧链接立刻失效——已经拿到旧链接但还没加入的人会进不来。已加入的成员不受影响。",
        confirmText: "重新生成",
      })
      if (!ok) return
    }

    setBusy(true)
    const res = await fetch("/api/organization/invite-links", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role: newRole, expiryDays: newExpiry }),
    })
    const data = (await res.json().catch(() => null)) as { link?: InviteLink; error?: string } | null
    setBusy(false)
    if (!res.ok || !data?.link) return toast(data?.error ?? "创建失败", "error")
    setLink(data.link)
    await copyLink(data.link.code)
    toast("邀请链接已生成并复制", "success")
  }

  async function copyLink(code: string) {
    const url = `${window.location.origin}/organization/invite/${code}`
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      // 剪贴板在非 HTTPS 下不可用:把链接摊出来让用户手动选
      toast("复制失败,请手动复制", "error", { description: url })
    }
  }

  async function revokeLink(target: InviteLink) {
    const ok = await confirm({
      title: "撤销这条邀请链接?",
      message: "撤销后链接立刻失效,工作区将没有可用的邀请链接。已加入的成员不受影响。",
      confirmText: "撤销",
      danger: true,
    })
    if (!ok) return
    const res = await fetch(`/api/organization/invite-links?id=${target.id}`, { method: "DELETE" })
    if (!res.ok) return toast("撤销失败", "error")
    setLink(null)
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
          邀请他人加入后，他能访问这个工作区里的<strong className="font-medium text-ink">全部项目、技巧库与素材</strong>。
          角色目前只决定谁能管理成员，不限制看哪些项目。
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          共享的只有这些<strong className="font-medium text-ink">资产</strong>——
          AI 密钥是各人自己的，不会被带进来：成员在这里跑生成，烧的是他自己的额度。
        </p>
      </div>

      {/* 成员。不能用 overflow-hidden:Select 的浮层是 absolute 的 DOM 节点,会被裁掉 */}
      <section className="mb-6 rounded-xl border border-border bg-card shadow-sm">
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
              {/* UserAvatar 而不是裸 img:没配头像、或头像 URL 挂了都回落到默认头像 */}
              <UserAvatar
                src={m.image}
                alt={m.name || m.email}
                width={36}
                height={36}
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
                  <div className="w-28">
                    <Select
                      value={m.role}
                      options={roleOptions(myRole)}
                      onChange={(v) => void changeRole(m, v as OrgRole)}
                    />
                  </div>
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
        <section className="mb-6 rounded-xl border border-border bg-card shadow-sm">
          <header className="flex items-center gap-2 border-b border-border px-5 py-3.5">
            <Link2 className="h-4 w-4 text-muted-foreground" />
            <h3 className="font-heading text-base font-semibold tracking-tight text-ink">邀请链接</h3>
          </header>

          <div className="flex flex-wrap items-end gap-3 border-b border-border px-5 py-4">
            <div className="w-32">
              <p className="mb-1 text-xs text-muted-foreground">加入后的角色</p>
              {/* owner 不在列:一条链接可能被转发到任何地方,不该多出一个能解散工作区的人 */}
              <Select
                value={newRole}
                options={assignableByLink().map((r) => ({ value: r, label: ROLE_META[r].label }))}
                onChange={(v) => setNewRole(v as OrgRole)}
              />
            </div>
            <div className="w-28">
              <p className="mb-1 text-xs text-muted-foreground">有效期</p>
              <Select
                value={String(newExpiry)}
                options={EXPIRY_OPTIONS.map((o) => ({ value: String(o.days), label: o.label }))}
                onChange={(v) => setNewExpiry(Number(v))}
              />
            </div>
            <button
              onClick={() => void createLink()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : link ? (
                <RefreshCw className="h-4 w-4" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              {link ? "重新生成" : "生成链接"}
            </button>
            <p className="w-full text-[11px] leading-relaxed text-muted-foreground">
              同时只有一条有效链接，重新生成会让旧链接立刻失效。链接只能把人加进工作区，
              <strong className="font-medium text-ink">不能让人注册账号</strong>——没有账号的人点开后需要先登录/注册。
            </p>
          </div>

          {link === undefined ? (
            <div className="px-5 py-6 text-sm text-muted-foreground">读取中…</div>
          ) : link === null ? (
            <div className="px-5 py-8 text-center text-sm text-muted-foreground">
              目前没有可用的邀请链接。生成一条，分享给要加入的人。
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3 px-5 py-4">
              <code className="min-w-0 flex-1 truncate rounded-lg border border-border bg-background px-2.5 py-2 font-mono text-xs text-ink">
                {origin}/organization/invite/{link.code}
              </code>
              <RoleBadge role={link.role} />
              <span className="text-[11px] text-muted-foreground">
                已加入 {link.usedCount} 人
                {link.maxUses != null && ` / 上限 ${link.maxUses}`}
                {link.expiresAt && ` · ${new Date(link.expiresAt).toLocaleDateString("zh-CN")} 到期`}
              </span>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => void copyLink(link.code)}
                  title="复制链接"
                  className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-sage" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
                <button
                  onClick={() => void revokeLink(link)}
                  title="撤销"
                  className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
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
