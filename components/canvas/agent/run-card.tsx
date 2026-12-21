"use client"

import { useEffect, useState } from "react"

export type AgentRunInfo = {
  id: string
  status: string
  mode: string
  scope: string
  pending?: { text: string; options?: string[] }
}

// 会话切换时丢弃上一会话的观察结果，等待卡片以服务端状态为准。
export function useRun(projectId: string, sessionId: string | null, busy: boolean) {
  const [run, setRun] = useState<AgentRunInfo | null>(null)
  const url = `/api/projects/${projectId}/chat/run`
  useEffect(() => {
    if (!sessionId) return
    let closed = false
    let timer: ReturnType<typeof setTimeout>
    async function read() {
      try {
        const response = await fetch(url + "?sessionId=" + encodeURIComponent(sessionId!), { cache: "no-store" })
        if (!response.ok) return
        const current = await response.json()
        if (closed) return
        setRun(current)
        if (current?.status !== "running" && !busy) return
      } catch {
        if (closed) return
      }
      timer = setTimeout(read, 2500)
    }
    void read()
    return () => {
      closed = true
      clearTimeout(timer)
    }
  }, [url, sessionId, busy])

  // 插话排入当前循环，跟进消息等本轮工具执行结束再处理。
  async function control(action: "steer" | "followUp" | "stop", text = "") {
    if (!run) return false
    const result = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: run.id, action, text }) }).catch(() => null)
    if (result?.ok && action === "stop") setRun(null)
    return Boolean(result?.ok)
  }
  return { run, setRun, control }
}

// 待确认项只对当前版本显示，审批后的操作仍按原有授权执行。
export function RunCard({
  run,
  approve,
  reply,
  cancel,
}: {
  run: AgentRunInfo
  approve: () => void
  reply: (text: string) => void
  cancel: () => void
}) {
  const [draft, setDraft] = useState("")
  const [revising, setRevising] = useState(false)
  const isApproval = run.status === "waiting_approval"
  const options = run.pending?.options ?? []

  function submitDraft() {
    const text = draft.trim()
    if (!text) return
    setDraft("")
    setRevising(false)
    reply(text)
  }

  return (
    <section className="mb-2 rounded-xl border border-border bg-card p-3 text-xs text-ink shadow-sm">
      <div className="flex items-center justify-between">
        <strong className="font-medium">{isApproval ? "计划待确认" : "需要你的回答"}</strong>
        <button onClick={cancel} className="text-muted-foreground hover:text-ink">取消</button>
      </div>
      <p className="my-2 max-h-36 overflow-auto whitespace-pre-wrap leading-relaxed text-muted-foreground">
        {run.pending?.text}
      </p>
      {!isApproval && options.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {options.map(option => (
            <button
              key={option}
              type="button"
              onClick={() => reply(option)}
              className="rounded-full border border-border bg-background px-2.5 py-1 text-[11px] text-ink transition-colors hover:border-foreground/30 hover:bg-accent"
            >
              {option}
            </button>
          ))}
        </div>
      )}
      {isApproval && !revising ? (
        <div className="flex items-center gap-3 pt-1">
          <button
            type="button"
            onClick={approve}
            className="rounded-lg bg-ink px-3 py-1.5 font-medium text-paper hover:opacity-90"
          >
            批准执行
          </button>
          <button
            type="button"
            onClick={() => setRevising(true)}
            className="rounded-lg border border-border px-3 py-1.5 text-ink hover:bg-accent"
          >
            修订计划
          </button>
        </div>
      ) : (
        <div className="mt-2 flex items-center gap-1.5">
          <input
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing) return
              if (e.key === "Enter") {
                e.preventDefault()
                submitDraft()
              }
            }}
            placeholder={isApproval ? "说明需要修改的计划内容…" : "输入你的回答…"}
            className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-ink outline-none focus:border-foreground"
          />
          <button
            type="button"
            disabled={!draft.trim()}
            onClick={submitDraft}
            className="rounded-lg bg-ink px-3 py-1.5 font-medium text-paper disabled:opacity-40"
          >
            发送
          </button>
        </div>
      )}
    </section>
  )
}
