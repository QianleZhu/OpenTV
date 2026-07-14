"use client"

// 工作流切换器(画布右上角):一个 project 可有多个 workflow。
// 切换 = 改 URL 的 ?w(服务端按新 id 重新载图,编辑器按 key 重挂);
// 新建 / 重命名走 /workflows 接口,成功后跳转或刷新。

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { AnimatePresence, motion } from "motion/react"
import { Check, ChevronsUpDown, Loader2, Pencil, Plus } from "lucide-react"

type WorkflowSummary = { id: string; name: string }
type Mode = "list" | "create" | "rename"

export function WorkflowSwitcher({
  projectId,
  workflowId,
  workflows,
  disabled,
}: {
  projectId: string
  workflowId: string
  workflows: WorkflowSummary[]
  disabled: boolean
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<Mode>("list")
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const current = workflows.find((w) => w.id === workflowId)

  // 持久化选中的工作流:记住当前的;从导航进 /workflow(URL 无 ?w)时,跳回上次选的那个
  useEffect(() => {
    const key = `inspira:lastWorkflow:${projectId}`
    try {
      const urlW = new URLSearchParams(window.location.search).get("w")
      if (!urlW) {
        const remembered = localStorage.getItem(key)
        if (remembered && remembered !== workflowId) {
          router.replace(`/projects/${projectId}/workflow?w=${remembered}`)
          return // 跳转后以新 workflowId 重挂,再写入
        }
      }
      localStorage.setItem(key, workflowId)
    } catch {
      /* localStorage 不可用(隐私模式等)则忽略 */
    }
  }, [projectId, workflowId, router])

  function close() {
    setOpen(false)
    setMode("list")
    setName("")
    setError(null)
  }

  function switchTo(id: string) {
    if (id === workflowId) return close()
    close()
    router.push(`/projects/${projectId}/workflow?w=${id}`)
  }

  async function submitCreate() {
    const value = name.trim()
    if (!value) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/projects/${projectId}/workflows`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: value }),
      })
      const payload = (await res.json()) as {
        workflow?: WorkflowSummary
        error?: string
      }
      if (!res.ok || !payload.workflow) {
        setError(payload.error ?? "新建失败")
        return
      }
      close()
      router.push(`/projects/${projectId}/workflow?w=${payload.workflow.id}`)
    } catch {
      setError("网络异常,请重试")
    } finally {
      setBusy(false)
    }
  }

  async function submitRename() {
    const value = name.trim()
    if (!value) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(
        `/api/projects/${projectId}/workflows/${workflowId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: value }),
        },
      )
      if (!res.ok) {
        const payload = (await res.json()) as { error?: string }
        setError(payload.error ?? "重命名失败")
        return
      }
      setMode("list")
      setName("")
      router.refresh() // 服务端重发清单,切换器名称更新(编辑器不重挂)
    } catch {
      setError("网络异常,请重试")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative">
      <button
        onClick={() => (open ? close() : setOpen(true))}
        disabled={disabled}
        title="切换工作流"
        className="inline-flex max-w-56 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-2 text-sm text-ink shadow-sm transition-colors hover:border-foreground/25 disabled:opacity-40"
      >
        <span className="truncate">{current?.name ?? "工作流"}</span>
        <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            className="absolute right-0 top-full z-20 mt-2 w-72 rounded-xl border border-border bg-card p-2 shadow-lg"
          >
            {mode === "list" && (
              <>
                <p className="px-2 py-1.5 text-[10px] tracking-wider text-muted-foreground">
                  本项目的工作流
                </p>
                <div className="max-h-72 overflow-y-auto">
                  {workflows.map((w) => {
                    const active = w.id === workflowId
                    return (
                      <button
                        key={w.id}
                        onClick={() => switchTo(w.id)}
                        className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                          active ? "bg-accent" : "hover:bg-accent/60"
                        }`}
                      >
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                          {active && <Check className="h-3.5 w-3.5 text-vermilion" />}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-sm text-ink">
                          {w.name}
                        </span>
                      </button>
                    )
                  })}
                </div>

                <div className="mt-1 border-t border-border pt-1">
                  <button
                    onClick={() => {
                      setMode("rename")
                      setName(current?.name ?? "")
                      setError(null)
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-foreground/80 transition-colors hover:bg-accent/60"
                  >
                    <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
                    重命名当前
                  </button>
                  <button
                    onClick={() => {
                      setMode("create")
                      setName("")
                      setError(null)
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-foreground/80 transition-colors hover:bg-accent/60"
                  >
                    <Plus className="h-3.5 w-3.5 text-muted-foreground" />
                    新建工作流
                  </button>
                </div>
              </>
            )}

            {mode !== "list" && (
              <div className="p-1">
                <p className="mb-2 px-1 text-[11px] font-medium text-ink">
                  {mode === "create" ? "新建工作流" : "重命名工作流"}
                </p>
                <input
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      void (mode === "create" ? submitCreate() : submitRename())
                    } else if (e.key === "Escape") {
                      setMode("list")
                    }
                  }}
                  maxLength={40}
                  placeholder="工作流名称"
                  className="mb-2 h-9 w-full rounded-md border border-border bg-background px-3 text-sm text-ink outline-none transition-colors placeholder:text-muted-foreground/50 hover:border-foreground/25 focus:border-foreground/40"
                />
                {error && <p className="mb-2 px-1 text-[11px] text-vermilion">{error}</p>}
                <div className="flex items-center gap-2">
                  <button
                    onClick={mode === "create" ? submitCreate : submitRename}
                    disabled={busy || !name.trim()}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-ink px-3 py-1.5 text-sm font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-40"
                  >
                    {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {mode === "create" ? "创建" : "保存"}
                  </button>
                  <button
                    onClick={() => {
                      setMode("list")
                      setError(null)
                    }}
                    className="rounded-md border border-border px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:text-ink"
                  >
                    取消
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
