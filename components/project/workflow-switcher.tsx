"use client"

// 工作流切换器(画布右上角):一个 project 可有多个 workflow。
// 切换 = 改 URL 的 ?w(服务端按新 id 重新载图,编辑器按 key 重挂);
// 新建 / 重命名走 /workflows 接口,成功后跳转或刷新。

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { AnimatePresence, motion } from "motion/react"
import {
  Check,
  ChevronsUpDown,
  LayoutTemplate,
  Loader2,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react"

type WorkflowSummary = { id: string; name: string }
type PresetItem = { skillId: string; skillName: string; presetId: string; name: string; description: string }
type ContentItem = { id: string; name: string; kind: string | null }
type Mode = "list" | "create" | "rename" | "blueprint" | "confirm-delete"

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
  // 从蓝图新建:蓝图清单 / 内容清单 + 选中项
  const [presets, setPresets] = useState<PresetItem[]>([])
  const [contents, setContents] = useState<ContentItem[]>([])
  const [presetId, setPresetId] = useState("")
  const [contentId, setContentId] = useState("")

  const current = workflows.find((w) => w.id === workflowId)

  // 持久化选中的工作流:记住当前的;从导航进 /workflow(URL 无 ?w)时,跳回上次选的那个
  useEffect(() => {
    if (!workflowId) return // 空状态(项目无工作流):不做记忆/跳转,避免跳回已删的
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
    setPresetId("")
    setContentId("")
  }

  /// 进入「从蓝图新建」:拉可用蓝图 + 项目内容对象(供两个下拉)
  async function openBlueprint() {
    setMode("blueprint")
    setError(null)
    setPresetId("")
    setContentId("")
    try {
      const [pr, co] = await Promise.all([
        fetch(`/api/projects/${projectId}/presets`).then((r) => r.json()),
        fetch(`/api/projects/${projectId}/content`).then((r) => r.json()),
      ])
      setPresets((pr?.presets as PresetItem[]) ?? [])
      setContents((co?.items as ContentItem[]) ?? [])
    } catch {
      setError("加载蓝图 / 内容失败")
    }
  }

  /// 从蓝图 + 内容实例化一张工作流(参数由后端从内容自动推导)
  async function submitBlueprint() {
    if (!presetId) return // 内容可选:不绑内容也能建骨架
    const preset = presets.find((p) => p.presetId === presetId)
    const content = contents.find((c) => c.id === contentId)
    const auto = content ? `${content.name} · ${preset?.name ?? "蓝图"}` : `${preset?.name ?? "蓝图"}(骨架)`
    const wfName = (name.trim() || auto).slice(0, 40)
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/projects/${projectId}/workflows`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: wfName,
          preset: contentId ? { presetId, contentId } : { presetId },
        }),
      })
      const payload = (await res.json()) as { workflow?: WorkflowSummary; error?: string }
      if (!res.ok || !payload.workflow) {
        setError(payload.error ?? "从蓝图新建失败")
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

  /// 删除当前工作流(软删):删后跳到剩余的一张;没有了则回 /workflow(页面会补种默认)
  async function submitDelete() {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/projects/${projectId}/workflows/${workflowId}`, {
        method: "DELETE",
      })
      if (!res.ok) {
        const payload = (await res.json()) as { error?: string }
        setError(payload.error ?? "删除失败")
        return
      }
      // 清掉记忆的 lastWorkflow,否则会跳回已删的那张
      try {
        localStorage.removeItem(`inspira:lastWorkflow:${projectId}`)
      } catch {
        /* localStorage 不可用则忽略 */
      }
      const next = workflows.find((w) => w.id !== workflowId)
      close()
      router.push(
        next ? `/projects/${projectId}/workflow?w=${next.id}` : `/projects/${projectId}/workflow`,
      )
      router.refresh()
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
        <span className="truncate">{current?.name ?? "新建工作流"}</span>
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
                  {current && (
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
                  )}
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
                  <button
                    onClick={openBlueprint}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-foreground/80 transition-colors hover:bg-accent/60"
                  >
                    <LayoutTemplate className="h-3.5 w-3.5 text-muted-foreground" />
                    从蓝图新建
                  </button>
                  {current && (
                    <button
                      onClick={() => {
                        setMode("confirm-delete")
                        setError(null)
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-destructive/90 transition-colors hover:bg-destructive/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      删除当前
                    </button>
                  )}
                </div>
              </>
            )}

            {(mode === "create" || mode === "rename") && (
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

            {mode === "blueprint" && (
              <div className="p-1">
                <p className="mb-2 px-1 text-[11px] font-medium text-ink">从蓝图新建工作流</p>
                {presets.length === 0 ? (
                  <p className="px-1 py-2 text-[11px] text-muted-foreground">暂无可用蓝图</p>
                ) : (
                  <>
                    <label className="mb-1 block px-1 text-[10px] text-muted-foreground">蓝图</label>
                    <select
                      value={presetId}
                      onChange={(e) => setPresetId(e.target.value)}
                      className="mb-2 h-9 w-full rounded-md border border-border bg-background px-2 text-sm text-ink outline-none transition-colors hover:border-foreground/25 focus:border-foreground/40"
                    >
                      <option value="">选择蓝图…</option>
                      {presets.map((p) => (
                        <option key={p.presetId} value={p.presetId}>
                          {p.skillName} · {p.name}
                        </option>
                      ))}
                    </select>
                    <label className="mb-1 block px-1 text-[10px] text-muted-foreground">
                      绑定内容(可选)
                    </label>
                    <select
                      value={contentId}
                      onChange={(e) => setContentId(e.target.value)}
                      className="mb-2 h-9 w-full rounded-md border border-border bg-background px-2 text-sm text-ink outline-none transition-colors hover:border-foreground/25 focus:border-foreground/40"
                    >
                      <option value="">先不绑定 · 只建骨架看结构</option>
                      {contents.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    {presetId && (
                      <p className="mb-2 px-1 text-[10px] leading-relaxed text-muted-foreground">
                        {presets.find((p) => p.presetId === presetId)?.description}
                      </p>
                    )}
                    {!contentId && (
                      <p className="mb-2 px-1 text-[10px] leading-relaxed text-muted-foreground">
                        未绑定内容:先建骨架看结构,稍后在画布给「内容输入」节点绑定内容再运行。
                      </p>
                    )}
                  </>
                )}
                {error && <p className="mb-2 px-1 text-[11px] text-vermilion">{error}</p>}
                <div className="flex items-center gap-2">
                  <button
                    onClick={submitBlueprint}
                    disabled={busy || !presetId}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-ink px-3 py-1.5 text-sm font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-40"
                  >
                    {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    创建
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

            {mode === "confirm-delete" && (
              <div className="p-1">
                <p className="mb-2 px-1 text-[11px] font-medium text-ink">删除工作流</p>
                <p className="mb-3 px-1 text-[11px] leading-relaxed text-muted-foreground">
                  确定删除「{current?.name}」?它将从列表移除(已生成的产物不受影响)。
                </p>
                {error && <p className="mb-2 px-1 text-[11px] text-vermilion">{error}</p>}
                <div className="flex items-center gap-2">
                  <button
                    onClick={submitDelete}
                    disabled={busy}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-destructive px-3 py-1.5 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-40"
                  >
                    {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    删除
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
