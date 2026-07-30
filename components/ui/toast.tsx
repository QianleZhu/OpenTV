"use client"

// 全局 toast。挂在【根布局】——画布(/canvas/[id])在 (app) 之外,只挂 (app) 的话画布里用不了。
// 用法:
//   const toast = useToast()
//   toast("已保存")                                  // 成功(默认)
//   toast("更新失败,请重试", "error")                 // 失败(红色,停留更久)
//   toast("尚未配置密钥", "error", { href: "/settings", label: "去设置 →" })  // 带一条去处
// 约定:一句话说清「发生了什么」,失败要说清下一步;不要拿 toast 说长篇错误。

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { Check, X, AlertCircle, Info } from "lucide-react"

type ToastType = "success" | "error" | "info"

/// 可选的行动入口(比如「去设置 → AI 服务」),点了就跳
type ToastAction = { href: string; label: string }

type ToastOptions = { action?: ToastAction; description?: string; durationMs?: number }

interface Toast {
  id: number
  message: string
  type: ToastType
  action?: ToastAction
  description?: string
}

interface ToastContextValue {
  toast: (message: string, type?: ToastType, options?: ToastOptions) => void
}

/// 失败要给人时间读完(还可能要点那条链接);成功一闪而过就行
const DURATION: Record<ToastType, number> = { success: 3000, info: 4000, error: 7000 }
const MAX_VISIBLE = 3

const ToastContext = createContext<ToastContextValue | null>(null)

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const counter = useRef(0)
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>())

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id)
    if (timer) {
      clearTimeout(timer)
      timers.current.delete(id)
    }
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const toast = useCallback(
    (message: string, type: ToastType = "success", options?: ToastOptions) => {
      const id = ++counter.current
      setToasts((prev) => {
        // 同一句话连着弹(连点保存/反复失败)只保留最新那条,不堆一屏
        const deduped = prev.filter((t) => t.message !== message)
        const next = [
          ...deduped,
          { id, message, type, action: options?.action, description: options?.description },
        ]
        return next.slice(-MAX_VISIBLE)
      })
      const timer = setTimeout(() => dismiss(id), options?.durationMs ?? DURATION[type])
      timers.current.set(id, timer)
    },
    [dismiss],
  )

  // 卸载时清掉所有定时器,别在已卸载的树上 setState
  useEffect(() => {
    const map = timers.current
    return () => {
      map.forEach((t) => clearTimeout(t))
      map.clear()
    }
  }, [])

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <ToastList toasts={toasts} onDismiss={dismiss} />
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error("useToast 必须在 ToastProvider 内使用(已挂在根布局)")
  return ctx.toast
}

function ToastList({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  if (toasts.length === 0) return null
  return (
    <div
      className="pointer-events-none fixed bottom-6 right-6 z-[100] flex flex-col gap-2"
      role="region"
      aria-label="消息提示"
    >
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} onDismiss={onDismiss} />
      ))}
    </div>
  )
}

/// 卡片样式:白底 + 细边框 + 方角 + 柔和投影(和 app 内的卡片同一语言),
/// 颜色只用在左侧那枚小图标上——正文一律墨色,不做整块染色。
function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: (id: number) => void }) {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const raf = requestAnimationFrame(() => setVisible(true))
    return () => cancelAnimationFrame(raf)
  }, [])

  const Icon = toast.type === "success" ? Check : toast.type === "error" ? AlertCircle : Info
  // 失败用 --destructive(红)。别用 --vermilion:那个 token 现在是品牌蓝,红色报错会变蓝
  const iconSkin =
    toast.type === "error"
      ? "bg-destructive/10 text-destructive"
      : toast.type === "success"
        ? "bg-sage/10 text-sage"
        : "bg-foreground/[0.06] text-ink"

  return (
    <div
      role="alert"
      aria-live={toast.type === "error" ? "assertive" : "polite"}
      className={`pointer-events-auto flex w-[360px] max-w-[calc(100vw-3rem)] items-start gap-3 rounded-lg border border-border bg-card p-3.5 shadow-[0_12px_32px_-12px_rgba(0,0,0,0.28)] transition-all duration-300 ease-out ${
        visible ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"
      }`}
    >
      <span
        className={`mt-px grid h-5 w-5 shrink-0 place-items-center rounded-full ${iconSkin}`}
      >
        <Icon className="h-3 w-3" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium leading-snug text-ink">{toast.message}</p>
        {toast.description && (
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{toast.description}</p>
        )}
        {toast.action && (
          <Link
            href={toast.action.href}
            onClick={() => onDismiss(toast.id)}
            className="mt-2.5 inline-flex items-center rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:border-foreground/30 hover:bg-card"
          >
            {toast.action.label}
          </Link>
        )}
      </div>
      <button
        onClick={() => onDismiss(toast.id)}
        className="-mr-1 -mt-1 shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-foreground/[0.04] hover:text-ink"
        aria-label="关闭"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
