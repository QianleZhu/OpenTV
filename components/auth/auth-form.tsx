"use client"

import { useState, useEffect } from "react"
import { motion, AnimatePresence } from "motion/react"
import { ArrowRight, Loader2 } from "lucide-react"

function GithubMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M12 .5C5.37.5 0 5.78 0 12.29c0 5.2 3.44 9.6 8.21 11.16.6.11.82-.25.82-.56 0-.28-.01-1.02-.02-2-3.34.71-4.04-1.58-4.04-1.58-.55-1.37-1.34-1.74-1.34-1.74-1.09-.73.08-.72.08-.72 1.2.08 1.84 1.21 1.84 1.21 1.07 1.79 2.81 1.27 3.5.97.11-.76.42-1.27.76-1.56-2.67-.3-5.47-1.31-5.47-5.83 0-1.29.47-2.34 1.24-3.17-.12-.3-.54-1.52.12-3.18 0 0 1.01-.32 3.3 1.21a11.6 11.6 0 0 1 3-.4c1.02 0 2.04.13 3 .4 2.28-1.53 3.29-1.21 3.29-1.21.66 1.66.24 2.88.12 3.18.77.83 1.24 1.88 1.24 3.17 0 4.53-2.81 5.53-5.49 5.82.43.37.81 1.1.81 2.22 0 1.6-.01 2.9-.01 3.29 0 .32.21.69.83.57A12.02 12.02 0 0 0 24 12.29C24 5.78 18.63.5 12 .5Z" />
    </svg>
  )
}
import Link from "next/link"
import { useRouter } from "next/navigation"
import { authClient } from "@/lib/auth-client"
import { safeRedirectTarget } from "@/lib/auth-security"

type Mode = "login" | "register"

// better-auth 的英文错误码 → 中文
const ERR_CN: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "邮箱或密码不正确",
  USER_ALREADY_EXISTS: "该邮箱已注册，请直接登录",
  PASSWORD_TOO_SHORT: "密码至少 8 位",
  // 验证码只用于登录已有账号（服务端 disableSignUp），陌生邮箱会拿到 INVALID_OTP
  INVALID_OTP: "验证码不正确或已过期；若还没有账号，请先用邀请码注册",
  USER_NOT_FOUND: "该邮箱还没有账号，请先用邀请码注册",
}
function toCN(code?: string, msg?: string) {
  return (code && ERR_CN[code]) || msg || "出错了，请重试"
}

function Field({
  label,
  type = "text",
  placeholder,
  autoComplete,
  value,
  onChange,
  minLength,
}: {
  label: string
  type?: string
  placeholder: string
  autoComplete?: string
  value: string
  onChange: (v: string) => void
  minLength?: number
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs tracking-[0.2em] text-muted-foreground">
        {label}
      </span>
      <input
        type={type}
        required
        minLength={minLength}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        className="w-full border-b border-border bg-transparent pb-2 text-base text-ink outline-none transition-colors placeholder:text-muted-foreground/50 focus:border-vermilion"
      />
    </label>
  )
}

function redirectTarget() {
  if (typeof window === "undefined") return "/workspace"
  return safeRedirectTarget(
    new URLSearchParams(window.location.search).get("redirect"),
  )
}

export function AuthForm({
  defaultMode = "register",
  inviteRequired = false,
}: {
  defaultMode?: Mode
  /** 服务端是否开着邀请码门禁（由页面读 env 传进来，真正的校验在服务端） */
  inviteRequired?: boolean
}) {
  const [mode, setMode] = useState<Mode>(defaultMode)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [inviteCode, setInviteCode] = useState("")
  // 邮箱验证码（OTP）免密登录/注册
  const [method, setMethod] = useState<"password" | "otp">("password")
  const [otpSent, setOtpSent] = useState(false)
  const [otp, setOtp] = useState("")
  // 密码注册的第二步：等待输入邮箱验证码
  const [pendingVerify, setPendingVerify] = useState(false)
  // 重发验证码的 60s 倒计时（前端体验；真正的限流在服务端）
  const [cooldown, setCooldown] = useState(0)
  const router = useRouter()

  useEffect(() => {
    if (cooldown <= 0) return
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => clearTimeout(t)
  }, [cooldown])

  function goAfterAuth() {
    router.push(redirectTarget())
    router.refresh()
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      if (mode === "register") {
        // 创建未验证账号并发出验证码 → 进入第二步输码
        // 邀请码走请求头（不进 body，也就不会被当成用户字段落库）；校验在服务端钩子里
        const { error } = await authClient.signUp.email({
          name,
          email,
          password,
          fetchOptions: { headers: { "x-invite-code": inviteCode.trim() } },
        })
        if (error) throw error
        setPendingVerify(true)
        setCooldown(60)
        setLoading(false)
        return
      }
      const { error } = await authClient.signIn.email({ email, password })
      if (error) throw error
      goAfterAuth()
    } catch (err) {
      const e2 = err as { code?: string; message?: string }
      setError(toCN(e2.code, e2.message))
      setLoading(false)
    }
  }

  // 注册第二步：校验邮箱验证码 → 完成注册并登录
  async function verifyRegister(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    const { error } = await authClient.emailOtp.verifyEmail({ email, otp })
    if (error) {
      setError(toCN(error.code, error.message))
      setLoading(false)
      return
    }
    const { error: e2 } = await authClient.signIn.email({ email, password })
    if (e2) {
      setError(toCN(e2.code, e2.message))
      setLoading(false)
      return
    }
    goAfterAuth()
  }

  async function resendRegisterCode() {
    if (cooldown > 0) return
    setError(null)
    const { error } = await authClient.emailOtp.sendVerificationOtp({
      email,
      type: "email-verification",
    })
    if (error) {
      setError(toCN(error.code, error.message))
      return
    }
    setCooldown(60)
  }

  // 发送验证码（sign-in 类型；该邮箱不存在会在验证时自动创建账号）
  async function sendCode() {
    if (cooldown > 0) return
    if (!email) {
      setError("请先填写邮箱")
      return
    }
    setError(null)
    setLoading(true)
    const { error } = await authClient.emailOtp.sendVerificationOtp({
      email,
      type: "sign-in",
    })
    setLoading(false)
    if (error) {
      setError(toCN(error.code, error.message))
      return
    }
    setOtpSent(true)
    setCooldown(60)
  }

  // 校验验证码 → 登录/注册
  async function verifyCode(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    const { error } = await authClient.signIn.emailOtp({ email, otp })
    if (error) {
      setError(toCN(error.code, error.message))
      setLoading(false)
      return
    }
    goAfterAuth()
  }

  function switchMethod(on: boolean) {
    setMethod(on ? "otp" : "password")
    setError(null)
    setOtpSent(false)
    setOtp("")
    setPendingVerify(false)
  }

  async function social(provider: "google" | "github") {
    setError(null)
    const { error } = await authClient.signIn.social({
      provider,
      callbackURL: redirectTarget(),
    })
    if (error) setError(toCN(error.code, error.message))
  }

  return (
    <div className="flex w-full max-w-md flex-col">
      <Link href="/" className="mb-10 flex items-center gap-2.5 lg:hidden">
        <span className="relative flex h-4 w-4 items-center justify-center">
          <span className="absolute inset-0 rounded-full border border-vermilion" />
          <span className="h-1.5 w-1.5 rounded-full bg-vermilion" />
        </span>
        <span className="text-xl font-semibold tracking-tight">OpenTV</span>
      </Link>

      {/* tab switch */}
      <div className="relative mb-10 inline-flex w-fit gap-8 text-sm">
        {(["register", "login"] as Mode[]).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => {
              setMode(m)
              setError(null)
              setPendingVerify(false)
              setOtp("")
            }}
            className={`relative pb-2 transition-colors ${mode === m ? "text-ink" : "text-muted-foreground hover:text-ink"}`}
          >
            {m === "register" ? "创建账号" : "登录"}
            {mode === m && (
              <motion.span
                layoutId="auth-underline"
                className="absolute inset-x-0 -bottom-px h-0.5 bg-vermilion"
                transition={{ type: "spring", stiffness: 400, damping: 32 }}
              />
            )}
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={mode}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        >
          <h1 className="font-serif text-3xl leading-tight text-ink text-balance">
            {mode === "register" ? "创建你的账号" : "回到你的工作台"}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            {mode === "register"
              ? "注册后，说出你的想法，Agent 帮你想，工作流帮你做成片。"
              : "回来继续，让 Agent 和工作流接着把活干完。"}
          </p>

          {method === "password" ? (
            mode === "register" && pendingVerify ? (
              <form
                onSubmit={verifyRegister}
                className="mt-8 flex flex-col gap-6"
              >
                <p className="text-sm leading-relaxed text-muted-foreground">
                  验证码已发往 <span className="text-ink">{email}</span>。
                  开发环境请在运行 dev 的终端查看。
                </p>
                <Field
                  label="验证码"
                  placeholder="邮箱收到的 6 位数字"
                  autoComplete="one-time-code"
                  value={otp}
                  onChange={setOtp}
                  minLength={6}
                />
                {error && (
                  <p className="-mt-2 text-sm text-vermilion">{error}</p>
                )}
                <button
                  type="submit"
                  disabled={loading}
                  className="group mt-2 inline-flex items-center justify-center gap-2 bg-ink px-6 py-3.5 text-sm tracking-wide text-paper transition-colors hover:bg-vermilion disabled:opacity-70"
                >
                  {loading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      完成注册
                      <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                    </>
                  )}
                </button>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <button
                    type="button"
                    onClick={() => {
                      setPendingVerify(false)
                      setOtp("")
                      setError(null)
                    }}
                    className="hover:text-ink"
                  >
                    改邮箱 / 密码
                  </button>
                  <button
                    type="button"
                    onClick={resendRegisterCode}
                    disabled={cooldown > 0}
                    className="transition-colors hover:text-ink disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:text-muted-foreground"
                  >
                    {cooldown > 0 ? `重发验证码 (${cooldown}s)` : "重发验证码"}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-6">
              {mode === "register" && (
                <Field
                  label="昵称"
                  placeholder="怎么称呼你"
                  value={name}
                  onChange={setName}
                  autoComplete="name"
                />
              )}
              <Field
                label="邮箱"
                type="email"
                placeholder="you@studio.com"
                autoComplete="email"
                value={email}
                onChange={setEmail}
              />
              <Field
                label="密码"
                type="password"
                placeholder="至少 8 位"
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                value={password}
                onChange={setPassword}
                minLength={8}
              />
              {mode === "register" && inviteRequired && (
                <div>
                  <Field
                    label="邀请码"
                    placeholder="OPENTV-XXXX-XXXX"
                    autoComplete="off"
                    value={inviteCode}
                    onChange={setInviteCode}
                  />
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                    目前是内测,注册需要邀请码。没有的话找我们要一个。
                  </p>
                </div>
              )}

              {error && <p className="-mt-2 text-sm text-vermilion">{error}</p>}

              <button
                type="submit"
                disabled={loading}
                className="group mt-2 inline-flex items-center justify-center gap-2 bg-ink px-6 py-3.5 text-sm tracking-wide text-paper transition-colors hover:bg-vermilion disabled:opacity-70"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    {mode === "register" ? "发送验证码" : "进入工作台"}
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </>
                )}
              </button>
              </form>
            )
          ) : (
            /* 邮箱验证码（免密）：发码 → 输码 → 登录已有账号 */
            <form onSubmit={verifyCode} className="mt-8 flex flex-col gap-6">
              <p className="-mb-1 text-xs leading-relaxed text-muted-foreground">
                验证码用于登录已有账号;新账号请用「邮箱 + 密码
                {inviteRequired ? " + 邀请码" : ""}」注册。
              </p>
              <Field
                label="邮箱"
                type="email"
                placeholder="you@studio.com"
                autoComplete="email"
                value={email}
                onChange={setEmail}
              />
              {otpSent && (
                <Field
                  label="验证码"
                  placeholder="邮箱收到的 6 位数字"
                  autoComplete="one-time-code"
                  value={otp}
                  onChange={setOtp}
                  minLength={6}
                />
              )}

              {error && <p className="-mt-2 text-sm text-vermilion">{error}</p>}

              {!otpSent ? (
                <button
                  type="button"
                  onClick={sendCode}
                  disabled={loading || cooldown > 0}
                  className="group mt-2 inline-flex items-center justify-center gap-2 bg-ink px-6 py-3.5 text-sm tracking-wide text-paper transition-colors hover:bg-vermilion disabled:opacity-70"
                >
                  {loading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : cooldown > 0 ? (
                    `重新发送 (${cooldown}s)`
                  ) : (
                    "发送验证码"
                  )}
                </button>
              ) : (
                <>
                  <button
                    type="submit"
                    disabled={loading}
                    className="group mt-2 inline-flex items-center justify-center gap-2 bg-ink px-6 py-3.5 text-sm tracking-wide text-paper transition-colors hover:bg-vermilion disabled:opacity-70"
                  >
                    {loading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <>
                        验证码登录
                        <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                      </>
                    )}
                  </button>
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <button
                      type="button"
                      onClick={() => {
                        setOtpSent(false)
                        setOtp("")
                        setError(null)
                      }}
                      className="hover:text-ink"
                    >
                      换个邮箱
                    </button>
                    <button
                      type="button"
                      onClick={sendCode}
                      disabled={cooldown > 0}
                      className="transition-colors hover:text-ink disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:text-muted-foreground"
                    >
                      {cooldown > 0 ? `重发验证码 (${cooldown}s)` : "重发验证码"}
                    </button>
                  </div>
                </>
              )}
            </form>
          )}

          {/* 密码 / 验证码 切换 */}
          <button
            type="button"
            onClick={() => switchMethod(method === "password")}
            className="mt-4 text-xs text-muted-foreground transition-colors hover:text-ink"
          >
            {method === "password" ? "用邮箱验证码登录 →" : "← 改用密码"}
          </button>

          <div className="mt-6 flex items-center gap-4 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            或
            <span className="h-px flex-1 bg-border" />
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => social("google")}
              className="flex items-center justify-center gap-2 border border-border py-3 text-sm text-ink transition-colors hover:border-ink"
            >
              <span className="font-serif text-base font-bold text-vermilion">G</span>
              Google
            </button>
            <button
              type="button"
              onClick={() => social("github")}
              className="flex items-center justify-center gap-2 border border-border py-3 text-sm text-ink transition-colors hover:border-ink"
            >
              <GithubMark className="h-4 w-4" />
              GitHub
            </button>
          </div>

          <p className="mt-8 text-xs leading-relaxed text-muted-foreground">
            {mode === "register" ? "创建账号即表示同意" : "登录即表示同意"}
            <span className="text-ink"> 服务条款 </span>与
            <span className="text-ink"> 隐私政策</span>。
          </p>
        </motion.div>
      </AnimatePresence>
    </div>
  )
}
