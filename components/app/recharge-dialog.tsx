"use client"

import { useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { X, Check, Sparkles } from "lucide-react"
import { RECHARGE_PACKAGES } from "@/lib/mock/app-data"

const PAY_METHODS = [
  { key: "wechat", label: "微信支付", color: "oklch(0.62 0.13 150)" },
  { key: "alipay", label: "支付宝", color: "oklch(0.6 0.13 240)" },
]

export function RechargeDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [selected, setSelected] = useState(1)
  const [pay, setPay] = useState("wechat")
  const pkg = RECHARGE_PACKAGES[selected]

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 backdrop-blur-sm sm:items-center sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            className="w-full max-w-md overflow-hidden rounded-t-3xl border border-border bg-card sm:rounded-3xl"
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border px-6 py-4">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-vermilion" />
                <h2 className="font-heading text-lg font-semibold tracking-tight text-ink">充值积分</h2>
              </div>
              <button onClick={onClose} aria-label="关闭" className="text-muted-foreground hover:text-ink">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="px-6 py-5">
              <div className="grid grid-cols-2 gap-3">
                {RECHARGE_PACKAGES.map((p, i) => (
                  <button
                    key={p.credits}
                    onClick={() => setSelected(i)}
                    className={`relative rounded-xl border p-4 text-left transition-colors ${
                      selected === i ? "border-vermilion bg-vermilion/5" : "border-border bg-background hover:border-foreground/20"
                    }`}
                  >
                    {p.popular && (
                      <span className="absolute -top-2 right-3 rounded-full bg-vermilion px-2 py-0.5 text-[10px] text-paper">
                        最划算
                      </span>
                    )}
                    <p className="font-heading text-xl font-semibold tracking-tight text-ink tabular-nums">
                      {p.credits.toLocaleString()}
                    </p>
                    <p className="text-xs text-muted-foreground">积分{p.bonus ? ` · 赠 ${p.bonus.toLocaleString()}` : ""}</p>
                    <p className="mt-2 text-sm font-medium text-vermilion">¥{p.price}</p>
                  </button>
                ))}
              </div>

              <p className="mt-5 mb-2 text-xs tracking-[0.15em] text-muted-foreground">支付方式</p>
              <div className="grid grid-cols-2 gap-3">
                {PAY_METHODS.map((m) => (
                  <button
                    key={m.key}
                    onClick={() => setPay(m.key)}
                    className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm transition-colors ${
                      pay === m.key ? "border-vermilion bg-vermilion/5 text-ink" : "border-border bg-background text-muted-foreground"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: m.color }} />
                      {m.label}
                    </span>
                    {pay === m.key && <Check className="h-4 w-4 text-vermilion" />}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-border px-6 py-4">
              <div>
                <p className="text-xs text-muted-foreground">应付</p>
                <p className="font-heading text-2xl font-semibold tracking-tight text-ink">¥{pkg.price}</p>
              </div>
              <button
                onClick={onClose}
                className="rounded-full bg-ink px-6 py-2.5 text-sm font-medium text-paper transition-opacity hover:opacity-90"
              >
                确认支付
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
