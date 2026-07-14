"use client"

import { type FormEvent, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { KeyRound, ShieldCheck } from "lucide-react"
import { useToast } from "@/components/ui/toast"
import { authClient } from "@/lib/auth-client"
import { passwordUpdateSchema } from "@/lib/password"

type Mode = "idle" | "change" | "otp"

function messageFromError(error: { message?: string } | null, fallback: string) {
  return error?.message || fallback
}

async function fetchHasPassword() {
  const response = await fetch("/api/account/security", { cache: "no-store" })
  if (!response.ok) throw new Error("security state unavailable")
  const result = (await response.json()) as { hasPassword: boolean }
  return result.hasPassword
}

export function PasswordBlock({ email }: { email: string }) {
  const router = useRouter()
  const toast = useToast()
  const [hasPassword, setHasPassword] = useState<boolean | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [mode, setMode] = useState<Mode>("idle")
  const [busy, setBusy] = useState(false)
  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmation, setConfirmation] = useState("")
  const [otp, setOtp] = useState("")
  const [cooldown, setCooldown] = useState(0)

  async function loadSecurityState() {
    try {
      const result = await fetchHasPassword()
      setLoadFailed(false)
      setHasPassword(result)
    } catch {
      setLoadFailed(true)
    }
  }

  useEffect(() => {
    let active = true
    void fetchHasPassword()
      .then((result) => {
        if (!active) return
        setHasPassword(result)
      })
      .catch(() => {
        if (!active) return
        setLoadFailed(true)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setInterval(() => {
      setCooldown((value) => Math.max(0, value - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [cooldown])

  function clearDraft() {
    setCurrentPassword("")
    setNewPassword("")
    setConfirmation("")
    setOtp("")
  }

  async function sendOtp() {
    if (!email || busy || cooldown > 0) return
    setBusy(true)
    try {
      const result = await authClient.emailOtp.requestPasswordReset({ email })
      if (result.error) {
        toast(messageFromError(result.error, "验证码发送失败，请重试"), "error")
        return
      }
      setMode("otp")
      setCooldown(60)
      toast("验证码已发送到登录邮箱", "success")
    } catch {
      toast("网络错误，验证码发送失败", "error")
    } finally {
      setBusy(false)
    }
  }

  async function startEditing() {
    if (hasPassword) {
      setMode("change")
    } else {
      await sendOtp()
    }
  }

  async function changeExistingPassword(event: FormEvent) {
    event.preventDefault()
    const parsed = passwordUpdateSchema.safeParse({
      password: newPassword,
      confirmation,
    })
    if (!parsed.success) {
      toast(parsed.error.issues[0]?.message ?? "新密码格式不正确", "error")
      return
    }
    if (!currentPassword) {
      toast("请输入当前密码", "error")
      return
    }

    setBusy(true)
    try {
      const result = await authClient.changePassword({
        currentPassword,
        newPassword: parsed.data.password,
        revokeOtherSessions: true,
      })
      if (result.error) {
        toast(messageFromError(result.error, "当前密码不正确或更新失败"), "error")
        return
      }
      clearDraft()
      setMode("idle")
      toast("密码已更新，其他设备已退出登录", "success")
    } catch {
      toast("网络错误，密码更新失败", "error")
    } finally {
      setBusy(false)
    }
  }

  async function setPasswordWithOtp(event: FormEvent) {
    event.preventDefault()
    const parsed = passwordUpdateSchema.safeParse({
      password: newPassword,
      confirmation,
    })
    if (!parsed.success) {
      toast(parsed.error.issues[0]?.message ?? "新密码格式不正确", "error")
      return
    }
    if (!/^\d{6}$/.test(otp)) {
      toast("请输入 6 位邮箱验证码", "error")
      return
    }

    setBusy(true)
    try {
      const result = await authClient.emailOtp.resetPassword({
        email,
        otp,
        password: parsed.data.password,
      })
      if (result.error) {
        toast(messageFromError(result.error, "验证码无效或已过期"), "error")
        return
      }
      toast("密码已设置，请重新登录", "success")
      router.push("/login")
    } catch {
      toast("网络错误，密码设置失败", "error")
    } finally {
      setBusy(false)
    }
  }

  if (hasPassword === null) {
    return (
      <SecurityRow
        title="登录密码"
        description={loadFailed ? "暂时无法读取安全状态" : "正在检查账户安全状态"}
        action={
          loadFailed ? (
            <button className="text-sm text-destructive" onClick={loadSecurityState}>
              重试
            </button>
          ) : null
        }
      />
    )
  }

  if (mode === "idle") {
    return (
      <SecurityRow
        title="登录密码"
        description={hasPassword ? "已设置密码" : "当前仅使用第三方账号登录"}
        action={
          <button
            onClick={startEditing}
            disabled={busy}
            className="rounded-full border border-border px-4 py-1.5 text-sm text-ink transition-colors hover:border-foreground/20 disabled:opacity-60"
          >
            {busy ? "处理中…" : hasPassword ? "修改密码" : "设置密码"}
          </button>
        }
      />
    )
  }

  if (mode === "change") {
    return (
      <form className="grid gap-4" onSubmit={changeExistingPassword}>
        <PasswordField
          label="当前密码"
          value={currentPassword}
          onChange={setCurrentPassword}
          autoComplete="current-password"
        />
        <PasswordField label="新密码" value={newPassword} onChange={setNewPassword} />
        <PasswordField label="确认新密码" value={confirmation} onChange={setConfirmation} />
        <FormActions
          busy={busy}
          submitLabel="更新密码"
          onCancel={() => {
            clearDraft()
            setMode("idle")
          }}
        />
      </form>
    )
  }

  return (
    <form className="grid gap-4" onSubmit={setPasswordWithOtp}>
      <label className="block">
        <span className="mb-2 block text-xs text-muted-foreground">邮箱验证码</span>
        <input
          aria-label="邮箱验证码"
          autoComplete="one-time-code"
          inputMode="numeric"
          maxLength={6}
          value={otp}
          onChange={(event) => setOtp(event.target.value.replace(/\D/g, ""))}
          className="w-full max-w-sm rounded-lg border border-border bg-background px-3 py-2 text-sm text-ink outline-none transition-colors focus:border-vermilion"
        />
      </label>
      <PasswordField label="新密码" value={newPassword} onChange={setNewPassword} />
      <PasswordField label="确认新密码" value={confirmation} onChange={setConfirmation} />
      <div className="text-xs text-muted-foreground">
        验证码已发送至 {email}。没有收到？
        <button
          type="button"
          disabled={busy || cooldown > 0}
          onClick={sendOtp}
          className="ml-1 text-vermilion disabled:text-muted-foreground"
        >
          {cooldown > 0 ? `${cooldown} 秒后重发` : "重新发送"}
        </button>
      </div>
      <FormActions
        busy={busy}
        submitLabel="确认设置"
        onCancel={() => {
          clearDraft()
          setMode("idle")
        }}
      />
    </form>
  )
}

function SecurityRow({
  title,
  description,
  action,
}: {
  title: string
  description: string
  action: React.ReactNode
}) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-border bg-background px-4 py-3.5">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted text-ink">
          <ShieldCheck className="h-4 w-4" />
        </span>
        <div>
          <p className="text-sm font-medium text-ink">{title}</p>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
      </div>
      {action}
    </div>
  )
}

function PasswordField({
  label,
  value,
  onChange,
  autoComplete = "new-password",
}: {
  label: string
  value: string
  onChange: (value: string) => void
  autoComplete?: string
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs text-muted-foreground">{label}</span>
      <div className="relative max-w-sm">
        <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
        <input
          aria-label={label}
          type="password"
          autoComplete={autoComplete}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="w-full rounded-lg border border-border bg-background py-2 pl-9 pr-3 text-sm text-ink outline-none transition-colors focus:border-vermilion"
        />
      </div>
    </label>
  )
}

function FormActions({
  busy,
  submitLabel,
  onCancel,
}: {
  busy: boolean
  submitLabel: string
  onCancel: () => void
}) {
  return (
    <div className="flex gap-3">
      <button
        type="submit"
        disabled={busy}
        className="rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-60"
      >
        {busy ? "提交中…" : submitLabel}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={onCancel}
        className="px-4 py-2.5 text-sm text-muted-foreground hover:text-ink disabled:opacity-60"
      >
        取消
      </button>
    </div>
  )
}
