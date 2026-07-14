"use client"

import { use, useState } from "react"
import { motion } from "motion/react"
import { Plug, Plus, Wrench, Circle } from "lucide-react"
import { MCP_SERVERS, type McpServer, type McpStatus } from "@/lib/project-data"

const statusMeta: Record<McpStatus, { label: string; dot: string; text: string }> = {
  connected: { label: "已连接", dot: "bg-sage", text: "text-sage" },
  disconnected: { label: "未连接", dot: "bg-muted-foreground", text: "text-muted-foreground" },
  error: { label: "异常", dot: "bg-destructive", text: "text-destructive" },
}

export default function McpPage({ params }: { params: Promise<{ id: string }> }) {
  use(params)
  const [servers, setServers] = useState<McpServer[]>(MCP_SERVERS)

  function toggle(id: string) {
    setServers((list) =>
      list.map((s) =>
        s.id === id
          ? { ...s, status: s.status === "connected" ? "disconnected" : "connected" }
          : s,
      ),
    )
  }

  const connected = servers.filter((s) => s.status === "connected").length
  const totalTools = servers.reduce((sum, s) => sum + s.tools.length, 0)

  return (
    <div className="mx-auto w-full max-w-4xl px-5 pb-24 pt-6 sm:px-8 lg:pt-10">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight text-ink sm:text-3xl">MCP 工具</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            给这条线接上外部能力:生图、配音、检索、合成、发布。连上后,Agent 和工作流节点都能调用。
          </p>
        </div>
        <button className="inline-flex shrink-0 items-center gap-2 rounded-full bg-ink px-4 py-2.5 text-sm font-medium text-paper transition-transform hover:scale-[1.02]">
          <Plus className="h-4 w-4" /> 接入 MCP
        </button>
      </div>

      <div className="mt-6 grid grid-cols-3 gap-3">
        {[
          { label: "已接入", value: servers.length },
          { label: "已连接", value: connected },
          { label: "可用工具", value: totalTools },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <p className="text-xs text-muted-foreground">{s.label}</p>
            <p className="mt-1 font-heading text-xl font-semibold tracking-tight text-ink">{s.value}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {servers.map((s) => {
          const meta = statusMeta[s.status]
          const on = s.status === "connected"
          return (
            <motion.div
              key={s.id}
              layout
              className="flex flex-col rounded-xl border border-border bg-card p-5 shadow-sm"
            >
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-ink">
                  <Plug className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink">{s.name}</p>
                  <p className="text-sm text-muted-foreground">{s.desc}</p>
                </div>
                <span className={`inline-flex items-center gap-1.5 text-[11px] ${meta.text}`}>
                  <Circle className={`h-2 w-2 rounded-full ${meta.dot}`} fill="currentColor" />
                  {meta.label}
                </span>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                  {s.transport}
                </span>
                {s.tools.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 rounded-md bg-accent px-2 py-0.5 text-[11px] text-foreground/70"
                  >
                    <Wrench className="h-3 w-3" /> {t}
                  </span>
                ))}
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
                <span className="text-xs text-muted-foreground">{s.tools.length} 个工具</span>
                <button
                  onClick={() => toggle(s.id)}
                  disabled={s.status === "error"}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                    on
                      ? "border border-border text-muted-foreground hover:text-ink"
                      : "bg-ink text-paper"
                  }`}
                >
                  {s.status === "error" ? "排查中" : on ? "断开" : "连接"}
                </button>
              </div>
            </motion.div>
          )
        })}
      </div>
    </div>
  )
}
