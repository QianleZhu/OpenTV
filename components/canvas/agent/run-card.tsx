"use client"

import { useEffect, useState } from "react"

type Run = { id: string; status: string; mode: string; scope: string; pending?: { text: string } }

// 会话切换时丢弃上一会话的观察结果，等待卡片以服务端状态为准。
export function useRun(projectId: string, sessionId: string | null, busy: boolean) {
  const [run, setRun] = useState<Run | null>(null)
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
export function RunCard({ run, approve, cancel }: { run: Run; approve: () => void; cancel: () => void }) {
  return <section className="mb-2 rounded-lg border border-border bg-card p-3 text-xs text-ink">
    <strong>{run.status === "waiting_approval" ? "计划待确认" : "需要你的回答"}</strong>
    <p className="my-2 max-h-36 overflow-auto whitespace-pre-wrap">{run.pending?.text}</p>
    <div className="flex gap-3">
      {run.status === "waiting_approval" && <button onClick={approve} className="text-vermilion">批准执行</button>}
      <button onClick={cancel}>取消</button>
    </div>
  </section>
}
