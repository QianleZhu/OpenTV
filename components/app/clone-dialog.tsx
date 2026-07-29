"use client"

import { useState } from "react"
import { motion, AnimatePresence } from "motion/react"
import { X, GitFork, Check, Loader2, ArrowRight } from "lucide-react"
import { KIND_META, type MarketItem } from "@/lib/mock/market-data"

export function CloneDialog({
  item,
  open,
  onClose,
}: {
  item: MarketItem
  open: boolean
  onClose: () => void
}) {
  const [name, setName] = useState(`${item.title} (我的副本)`)
  const [state, setState] = useState<"idle" | "loading" | "done">("idle")

  function clone() {
    setState("loading")
    setTimeout(() => setState("done"), 1300)
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div className="absolute inset-0 bg-ink/40 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <h3 className="inline-flex items-center gap-2 font-heading text-lg font-semibold tracking-tight text-ink">
                <GitFork className="h-4 w-4 text-vermilion" />
                Fork 这个{KIND_META[item.kind].label}
              </h3>
              <button onClick={onClose} className="text-muted-foreground hover:text-ink">
                <X className="h-4 w-4" />
              </button>
            </div>

            {state === "done" ? (
              <div className="flex flex-col items-center px-5 py-10 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-sage/10">
                  <Check className="h-6 w-6 text-sage" />
                </div>
                <p className="mt-4 font-heading text-lg font-semibold tracking-tight text-ink">已 fork 到你的空间</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  副本会标注来源 {item.author.handle},你可以自由修改。
                </p>
                <button
                  onClick={onClose}
                  className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-sm text-paper hover:bg-ink/90"
                >
                  去我的空间查看
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <div className="px-5 py-5">
                <p className="text-sm leading-relaxed text-muted-foreground">
                  会复制一份「{item.title}」到你的空间。原作者保留署名,你的副本会显示
                  <span className="text-foreground/80"> forked from {item.author.handle}</span>。
                </p>
                <label className="mt-4 block text-xs uppercase tracking-wider text-muted-foreground">
                  副本名称
                </label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm text-ink outline-none focus:border-vermilion"
                />

                <div className="mt-4 rounded-lg border border-border bg-background/60 p-3 text-xs leading-relaxed text-muted-foreground">
                  包含:{item.kind === "project" ? "风格配置 · 知识库 · 工作流模板" : KIND_META[item.kind].label + " 全部内容"}。
                  挂载的共享资源会以引用方式带入。
                </div>

                <button
                  onClick={clone}
                  disabled={state === "loading"}
                  className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full bg-vermilion px-4 py-2.5 text-sm font-medium text-paper transition-colors hover:bg-vermilion/90 disabled:opacity-70"
                >
                  {state === "loading" ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      正在 fork…
                    </>
                  ) : (
                    <>
                      <GitFork className="h-4 w-4" />
                      确认 fork
                    </>
                  )}
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
