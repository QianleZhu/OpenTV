"use client"

import { useState } from "react"
import { motion, AnimatePresence } from "motion/react"
import { ArrowRight, Loader2 } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"

type Mode = "login" | "register"

function Field({
  label,
  type = "text",
  placeholder,
  autoComplete,
}: {
  label: string
  type?: string
  placeholder: string
  autoComplete?: string
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs tracking-[0.2em] text-muted-foreground">{label}</span>
      <input
        type={type}
        placeholder={placeholder}
        autoComplete={autoComplete}
        className="w-full border-b border-border bg-transparent pb-2 text-base text-ink outline-none transition-colors placeholder:text-muted-foreground/50 focus:border-vermilion"
      />
    </label>
  )
}

export function AuthForm({ defaultMode = "register" }: { defaultMode?: Mode }) {
  const [mode, setMode] = useState<Mode>(defaultMode)
  const [loading, setLoading] = useState(false)
  const router = useRouter()

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    // front-end demo only — no real auth
    setTimeout(() => router.push("/workspace"), 1000)
  }

  return (
    <div className="flex w-full max-w-md flex-col">
      {/* mobile brand */}
      <Link href="/" className="mb-10 font-serif text-2xl tracking-tight lg:hidden">
        Inspira
      </Link>

      {/* tab switch */}
      <div className="relative mb-10 inline-flex w-fit gap-8 text-sm">
        {(["register", "login"] as Mode[]).map((m) => (
          <button
            key={m}
            onClick={() => setMode(m)}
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
              ? "注册后,说出你的想法,Agent 帮你想,工作流帮你做成片。"
              : "回来继续,让 Agent 和工作流接着把活干完。"}
          </p>

          <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-6">
            {mode === "register" && (
              <Field label="昵称" placeholder="怎么称呼你" />
            )}
            <Field label="邮箱" type="email" placeholder="you@studio.com" autoComplete="email" />
            <Field
              label="密码"
              type="password"
              placeholder="至少 8 位"
              autoComplete={mode === "register" ? "new-password" : "current-password"}
            />

            <button
              type="submit"
              disabled={loading}
              className="group mt-2 inline-flex items-center justify-center gap-2 bg-ink px-6 py-3.5 text-sm tracking-wide text-paper transition-colors hover:bg-vermilion disabled:opacity-70"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  {mode === "register" ? "创建并开始策划" : "进入工作台"}
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </>
              )}
            </button>
          </form>

          <div className="mt-6 flex items-center gap-4 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            或
            <span className="h-px flex-1 bg-border" />
          </div>

          <button className="mt-6 w-full border border-border py-3 text-sm text-ink transition-colors hover:border-ink">
            使用工作邮箱继续
          </button>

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
