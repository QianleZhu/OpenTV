"use client"

import { useState } from "react"
import { motion, AnimatePresence } from "motion/react"
import { Upload, X, Check, Loader2, Layers, Palette, BookOpen, Plug, Workflow, Globe, Lock } from "lucide-react"

type Kind = "project" | "style" | "knowledge" | "mcp" | "workflow"

const DIMENSIONS: { id: Kind; label: string; desc: string; icon: typeof Layers }[] = [
  { id: "project", label: "整条内容线", desc: "风格 + 知识库 + 工作流,一整套", icon: Layers },
  { id: "style", label: "风格预设", desc: "提示词 + 参数 + 范例", icon: Palette },
  { id: "knowledge", label: "知识库", desc: "精选资料集,可被挂载", icon: BookOpen },
  { id: "mcp", label: "MCP 工具", desc: "工具连接配置", icon: Plug },
  { id: "workflow", label: "工作流模板", desc: "节点编排流水线", icon: Workflow },
]

export function PublishButton({ projectName }: { projectName: string }) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<Kind>("project")
  const [visibility, setVisibility] = useState<"public" | "unlisted">("public")
  const [state, setState] = useState<"idle" | "loading" | "done">("idle")

  function publish() {
    setState("loading")
    setTimeout(() => setState("done"), 1300)
  }

  function close() {
    setOpen(false)
    setTimeout(() => setState("idle"), 200)
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="inline-flex shrink-0 items-center gap-2 rounded-full border border-border bg-card px-4 py-2.5 text-sm font-medium text-ink transition-colors hover:border-foreground/20"
      >
        <Upload className="h-4 w-4" />
        发布到市场
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
          >
            <div className="absolute inset-0 bg-ink/40 backdrop-blur-sm" onClick={close} />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 w-full max-w-lg overflow-hidden rounded-xl border border-border bg-card shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-border px-5 py-4">
                <h3 className="inline-flex items-center gap-2 font-heading text-lg font-semibold tracking-tight text-ink">
                  <Upload className="h-4 w-4 text-vermilion" />
                  发布到市场
                </h3>
                <button onClick={close} className="text-muted-foreground hover:text-ink">
                  <X className="h-4 w-4" />
                </button>
              </div>

              {state === "done" ? (
                <div className="flex flex-col items-center px-5 py-10 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-sage/10">
                    <Check className="h-6 w-6 text-sage" />
                  </div>
                  <p className="mt-4 font-heading text-lg font-semibold tracking-tight text-ink">已发布到市场</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    其他用户可以浏览、收藏并 fork。fork 时会标注来源是你。
                  </p>
                  <button
                    onClick={close}
                    className="mt-5 rounded-full bg-ink px-4 py-2 text-sm text-paper hover:bg-ink/90"
                  >
                    完成
                  </button>
                </div>
              ) : (
                <div className="max-h-[70vh] overflow-y-auto px-5 py-5">
                  <p className="text-sm text-muted-foreground">
                    选择要从「{projectName}」发布的维度。可以分享一整套,也可以只分享其中一部分。
                  </p>

                  <div className="mt-4 space-y-2">
                    {DIMENSIONS.map((d) => {
                      const Icon = d.icon
                      const active = kind === d.id
                      return (
                        <button
                          key={d.id}
                          onClick={() => setKind(d.id)}
                          className={`flex w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors ${
                            active ? "border-vermilion bg-vermilion/5" : "border-border hover:border-foreground/30"
                          }`}
                        >
                          <span
                            className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                              active ? "bg-vermilion text-paper" : "bg-accent text-ink"
                            }`}
                          >
                            <Icon className="h-4 w-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-ink">{d.label}</p>
                            <p className="text-xs text-muted-foreground">{d.desc}</p>
                          </div>
                          {active && <Check className="h-4 w-4 text-vermilion" />}
                        </button>
                      )
                    })}
                  </div>

                  <label className="mt-5 block text-xs uppercase tracking-wider text-muted-foreground">
                    可见性
                  </label>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button
                      onClick={() => setVisibility("public")}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 text-sm transition-colors ${
                        visibility === "public" ? "border-vermilion bg-vermilion/5 text-ink" : "border-border text-muted-foreground"
                      }`}
                    >
                      <Globe className="h-4 w-4" />
                      公开
                    </button>
                    <button
                      onClick={() => setVisibility("unlisted")}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 text-sm transition-colors ${
                        visibility === "unlisted" ? "border-vermilion bg-vermilion/5 text-ink" : "border-border text-muted-foreground"
                      }`}
                    >
                      <Lock className="h-4 w-4" />
                      仅链接可见
                    </button>
                  </div>

                  <button
                    onClick={publish}
                    disabled={state === "loading"}
                    className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full bg-vermilion px-4 py-2.5 text-sm font-medium text-paper transition-colors hover:bg-vermilion/90 disabled:opacity-70"
                  >
                    {state === "loading" ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        正在发布…
                      </>
                    ) : (
                      <>
                        <Upload className="h-4 w-4" />
                        发布
                      </>
                    )}
                  </button>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
