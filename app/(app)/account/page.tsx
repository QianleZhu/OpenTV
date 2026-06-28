"use client"

import { useEffect, useState } from "react"
import Image from "next/image"
import { useRouter } from "next/navigation"
import { Camera, Link2, ShieldCheck, LogOut } from "lucide-react"
import { authClient, useSession, signOut } from "@/lib/auth-client"
import { useToast } from "@/components/ui/toast"

function formatDate(d?: string | Date | null) {
  if (!d) return "—"
  try {
    return new Date(d).toLocaleDateString("zh-CN", {
      year: "numeric",
      month: "long",
      day: "numeric",
    })
  } catch {
    return "—"
  }
}

export default function AccountPage() {
  const router = useRouter()
  const { data: session } = useSession()
  const user = session?.user
  const [name, setName] = useState("")
  const [handle, setHandle] = useState("")
  const [bio, setBio] = useState("")
  const [avatarSrc, setAvatarSrc] = useState("/placeholder-user.jpg")
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [wechatBound, setWechatBound] = useState(false)
  const toast = useToast()

  useEffect(() => {
    if (user) {
      const u = user as { handle?: string; bio?: string } & typeof user
      // Session hydration initializes a local, editable profile draft.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setName(u.name || "")
      setHandle(u.handle || "")
      setBio(u.bio || "")
      setAvatarSrc(u.image || "/placeholder-user.jpg")
    }
  }, [user])

  async function save() {
    setSaving(true)
    try {
      const result = await authClient.updateUser({ name, bio } as Parameters<typeof authClient.updateUser>[0])
      if (result.error) {
        toast("保存失败，请重试", "error")
      } else {
        toast("个人资料已保存", "success")
        router.refresh()
      }
    } finally {
      setSaving(false)
    }
  }

  async function uploadAvatar(file: File) {
    setUploading(true)
    try {
      const res = await fetch("/api/upload/avatar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contentType: file.type, size: file.size }),
      })
      if (!res.ok) {
        const { error } = await res.json()
        toast(error || "获取上传地址失败", "error")
        return
      }
      const { uploadUrl, imageUrl } = await res.json()

      const put = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      })
      if (!put.ok) {
        toast("头像上传失败，请重试", "error")
        return
      }

      await authClient.updateUser({ image: imageUrl } as Parameters<typeof authClient.updateUser>[0])
      setAvatarSrc(imageUrl)
      toast("头像已更新", "success")
      router.refresh()
    } catch {
      toast("网络错误，请重试", "error")
    } finally {
      setUploading(false)
    }
  }

  async function handleSignOut() {
    await signOut()
    router.push("/login")
  }

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-8">
        <h2 className="font-heading text-3xl font-medium tracking-tight text-ink">个人资料</h2>
        <p className="mt-1 text-sm text-muted-foreground">管理你的头像、昵称与账户安全。</p>
      </div>

      {/* avatar + identity */}
      <Section title="基本信息" desc="这些信息会展示在你的创作里。">
        <div className="flex items-center gap-5">
          <label className={`group relative cursor-pointer ${uploading ? "pointer-events-none" : ""}`}>
            <Image
              src={avatarSrc || "/placeholder-user.jpg"}
              alt={name || "用户"}
              width={80}
              height={80}
              priority
              loading="eager"
              className="h-20 w-20 rounded-full object-cover"
            />
            <span className="absolute inset-0 flex items-center justify-center rounded-full bg-ink/50 text-paper opacity-0 transition-opacity group-hover:opacity-100">
              {uploading ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-paper border-t-transparent" />
              ) : (
                <Camera className="h-5 w-5" />
              )}
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) uploadAvatar(file)
              }}
            />
          </label>
          <div>
            <p className="text-sm font-medium text-ink">更换头像</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {uploading ? "上传中…" : "点击头像上传 · JPG / PNG · 建议 400×400 以上"}
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-5 sm:grid-cols-2">
          <Field label="昵称" value={name} onChange={setName} />
          <div>
            <span className="mb-2 block text-xs tracking-[0.15em] text-muted-foreground">用户名</span>
            <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
              @{handle || "—"}
            </p>
            <p className="mt-1.5 text-xs text-muted-foreground">用户名暂不支持修改，公开主页功能上线后开放。</p>
          </div>
        </div>
        <div className="mt-5">
          <label className="block">
            <span className="mb-2 block text-xs tracking-[0.15em] text-muted-foreground">简介</span>
            <textarea
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              rows={2}
              className="w-full resize-none rounded-lg border border-border bg-background px-3 py-2 text-sm text-ink outline-none transition-colors focus:border-vermilion"
            />
          </label>
        </div>
        <div className="mt-5 flex items-center gap-3">
          <button
            onClick={save}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {saving ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-paper border-t-transparent" /> : null}
            {saving ? "保存中…" : "保存修改"}
          </button>
        </div>
      </Section>

      {/* email / account */}
      <Section title="账户" desc="登录邮箱与会员信息。">
        <Row
          label="登录邮箱"
          value={user?.email || "—"}
          badge={user?.emailVerified ? "已验证" : undefined}
        />
        <Row label="会员套餐" value="免费版" action="管理" />
        <Row label="加入时间" value={formatDate(user?.createdAt)} />
        <div className="pt-4">
          <button
            onClick={handleSignOut}
            className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm text-muted-foreground transition-colors hover:border-vermilion/40 hover:text-vermilion"
          >
            <LogOut className="h-4 w-4" />
            退出登录
          </button>
        </div>
      </Section>

      {/* security */}
      <Section title="安全" desc="密码与账户保护。">
        <PasswordBlock />
      </Section>

      {/* connected accounts */}
      <Section title="绑定账号" desc="绑定后可用于快捷登录与消息通知。">
        <div className="flex items-center justify-between rounded-xl border border-border bg-background px-4 py-3.5">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[oklch(0.62_0.13_150)] text-paper">
              <Link2 className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-medium text-ink">微信</p>
              <p className="text-xs text-muted-foreground">
                {wechatBound ? "已绑定 · 微信昵称「林深」" : "未绑定"}
              </p>
            </div>
          </div>
          <button
            onClick={() => setWechatBound((v) => !v)}
            className={`rounded-full border px-4 py-1.5 text-sm transition-colors ${
              wechatBound
                ? "border-border text-muted-foreground hover:text-ink"
                : "border-ink bg-ink text-paper hover:opacity-90"
            }`}
          >
            {wechatBound ? "解绑" : "绑定微信"}
          </button>
        </div>
      </Section>
    </div>
  )
}

function Section({
  title,
  desc,
  children,
}: {
  title: string
  desc: string
  children: React.ReactNode
}) {
  return (
    <section className="mb-5 rounded-2xl border border-border bg-card p-6">
      <div className="mb-5">
        <h3 className="font-heading text-lg font-medium text-ink">{title}</h3>
        <p className="mt-0.5 text-sm text-muted-foreground">{desc}</p>
      </div>
      {children}
    </section>
  )
}

function Field({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (v: string) => void
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs tracking-[0.15em] text-muted-foreground">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-ink outline-none transition-colors focus:border-vermilion"
      />
    </label>
  )
}

function Row({
  label,
  value,
  action,
  badge,
}: {
  label: string
  value: string
  action?: string
  badge?: string
}) {
  return (
    <div className="flex items-center justify-between border-b border-border py-3.5 last:border-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <div className="flex items-center gap-3">
        <span className="text-sm text-ink">{value}</span>
        {badge && (
          <span className="rounded-full border border-vermilion/40 bg-vermilion/10 px-2.5 py-0.5 text-xs text-vermilion">
            {badge}
          </span>
        )}
        {action && (
          <button className="text-sm text-muted-foreground transition-colors hover:text-vermilion">
            {action}
          </button>
        )}
      </div>
    </div>
  )
}

function PasswordBlock() {
  const [editing, setEditing] = useState(false)
  if (!editing) {
    return (
      <div className="flex items-center justify-between rounded-xl border border-border bg-background px-4 py-3.5">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted text-ink">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div>
            <p className="text-sm font-medium text-ink">登录密码</p>
            <p className="text-xs text-muted-foreground">上次修改于 30 天前</p>
          </div>
        </div>
        <button
          onClick={() => setEditing(true)}
          className="rounded-full border border-border px-4 py-1.5 text-sm text-ink transition-colors hover:border-vermilion/40"
        >
          修改密码
        </button>
      </div>
    )
  }
  return (
    <div className="grid gap-4">
      <PwField label="当前密码" />
      <PwField label="新密码" />
      <PwField label="确认新密码" />
      <div className="flex gap-3">
        <button
          onClick={() => setEditing(false)}
          className="rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-paper transition-opacity hover:opacity-90"
        >
          更新密码
        </button>
        <button
          onClick={() => setEditing(false)}
          className="px-4 py-2.5 text-sm text-muted-foreground hover:text-ink"
        >
          取消
        </button>
      </div>
    </div>
  )
}

function PwField({ label }: { label: string }) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs tracking-[0.15em] text-muted-foreground">{label}</span>
      <input
        type="password"
        placeholder="••••••••"
        className="w-full max-w-sm rounded-lg border border-border bg-background px-3 py-2 text-sm text-ink outline-none transition-colors focus:border-vermilion"
      />
    </label>
  )
}
