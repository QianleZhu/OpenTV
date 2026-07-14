"use client"

import { useState } from "react"
import { motion, AnimatePresence } from "motion/react"
import {
  X,
  SlidersHorizontal,
  BookOpen,
  Plug,
  Settings2,
  Check,
  Lock,
  Users,
  Search,
  Plus,
} from "lucide-react"
import { KB_DOCS, MCP_SERVERS, MODEL_OPTIONS, AGENT_CONFIG } from "@/lib/project-data"

type TabId = "prompt" | "knowledge" | "mcp" | "advanced"

const TABS: { id: TabId; label: string; icon: typeof SlidersHorizontal }[] = [
  { id: "prompt", label: "提示词与参数", icon: SlidersHorizontal },
  { id: "knowledge", label: "知识库", icon: BookOpen },
  { id: "mcp", label: "MCP", icon: Plug },
  { id: "advanced", label: "高级", icon: Settings2 },
]

export function AgentConfigDialog({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const [tab, setTab] = useState<TabId>("prompt")
  const [model, setModel] = useState(AGENT_CONFIG.model)
  const [temperature, setTemperature] = useState(AGENT_CONFIG.temperature)
  const [topP, setTopP] = useState(AGENT_CONFIG.topP)
  const [maxTokens, setMaxTokens] = useState(AGENT_CONFIG.maxTokens)
  const [memory, setMemory] = useState(true)
  const [autoContinue, setAutoContinue] = useState(true)
  const [prompt, setPrompt] = useState(AGENT_CONFIG.systemPrompt)
  const [kb, setKb] = useState<Record<string, boolean>>(
    Object.fromEntries(KB_DOCS.map((k) => [k.id, k.status === "ready"])),
  )
  const [mcp, setMcp] = useState<Record<string, boolean>>(
    Object.fromEntries(MCP_SERVERS.map((m) => [m.id, m.status === "connected"])),
  )

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-ink/40 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 16 }}
            transition={{ type: "spring", stiffness: 260, damping: 26 }}
            className="relative flex h-[80vh] max-h-[680px] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
          >
            {/* header */}
            <div className="flex items-center justify-between border-b border-border px-6 py-4">
              <div>
                <h2 className="font-heading text-lg font-semibold tracking-tight text-ink">Agent 配置</h2>
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Lock className="h-3 w-3" />
                  此配置为你独享,不影响同一内容线的其他成员
                </p>
              </div>
              <button
                onClick={onClose}
                className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-ink"
                aria-label="关闭"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* body: tabs + content */}
            <div className="flex flex-1 overflow-hidden">
              {/* tab rail */}
              <nav className="flex w-44 shrink-0 flex-col gap-1 border-r border-border bg-background/50 p-3">
                {TABS.map((t) => {
                  const active = tab === t.id
                  return (
                    <button
                      key={t.id}
                      onClick={() => setTab(t.id)}
                      className={`relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
                        active ? "text-ink" : "text-muted-foreground hover:text-ink"
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="cfg-tab"
                          className="absolute inset-0 rounded-lg border border-border bg-card"
                          transition={{ type: "spring", stiffness: 320, damping: 30 }}
                        />
                      )}
                      <t.icon className="relative z-10 h-4 w-4" />
                      <span className="relative z-10">{t.label}</span>
                    </button>
                  )
                })}
              </nav>

              {/* content */}
              <div className="flex-1 overflow-y-auto p-6">
                {tab === "prompt" && (
                  <div className="space-y-6">
                    <Field label="模型">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {MODEL_OPTIONS.map((m) => (
                          <button
                            key={m}
                            onClick={() => setModel(m)}
                            className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-left text-sm transition-colors ${
                              model === m
                                ? "border-vermilion bg-vermilion/5"
                                : "border-border hover:border-foreground/30"
                            }`}
                          >
                            <span className="font-mono text-xs text-ink">{m}</span>
                            {model === m && <Check className="h-4 w-4 text-vermilion" />}
                          </button>
                        ))}
                      </div>
                    </Field>

                    <Field label="系统提示词" hint={`${prompt.length} 字`}>
                      <textarea
                        value={prompt}
                        onChange={(e) => setPrompt(e.target.value)}
                        rows={6}
                        className="w-full resize-none rounded-lg border border-border bg-background px-3 py-2.5 text-sm leading-relaxed text-ink outline-none transition-colors focus:border-vermilion"
                      />
                    </Field>

                    <Slider label="温度 (Temperature)" value={temperature} min={0} max={2} step={0.1} onChange={setTemperature} hint="越高越发散" />
                    <Slider label="Top-P" value={topP} min={0} max={1} step={0.05} onChange={setTopP} hint="核采样" />
                    <Slider label="最大 Token" value={maxTokens} min={512} max={8192} step={512} onChange={setMaxTokens} format={(v) => String(v)} />
                  </div>
                )}

                {tab === "knowledge" && (
                  <RefList
                    searchPlaceholder="搜索知识库文档"
                    items={KB_DOCS.map((k) => ({
                      id: k.id,
                      name: k.name,
                      meta: `${k.type} · ${k.chunks} 块 · ${k.scope === "shared" ? "团队共享" : "我的独享"}`,
                      shared: k.scope === "shared",
                      disabled: k.status !== "ready",
                      disabledNote: k.status !== "ready" ? "处理中,暂不可引用" : undefined,
                    }))}
                    state={kb}
                    onToggle={(id) => setKb((s) => ({ ...s, [id]: !s[id] }))}
                  />
                )}

                {tab === "mcp" && (
                  <RefList
                    searchPlaceholder="搜索 MCP 工具"
                    items={MCP_SERVERS.map((m) => ({
                      id: m.id,
                      name: m.name,
                      meta: `${m.tools.length} 个工具 · ${m.scope === "shared" ? "团队共享" : "我的独享"}`,
                      shared: m.scope === "shared",
                      disabled: m.status !== "connected",
                      disabledNote: m.status === "error" ? "连接异常" : m.status === "disconnected" ? "未连接" : undefined,
                    }))}
                    state={mcp}
                    onToggle={(id) => setMcp((s) => ({ ...s, [id]: !s[id] }))}
                  />
                )}

                {tab === "advanced" && (
                  <div className="space-y-1">
                    <Toggle
                      label="长期记忆"
                      desc="跨会话记住这条内容线的设定、已产出的集与风格偏好"
                      checked={memory}
                      onChange={() => setMemory((v) => !v)}
                    />
                    <Toggle
                      label="自动续写下一集"
                      desc="产出一集后,自动构思承接上一集的下一个选题"
                      checked={autoContinue}
                      onChange={() => setAutoContinue((v) => !v)}
                    />
                    <div className="pt-4">
                      <p className="mb-2 text-xs uppercase tracking-wider text-muted-foreground">停止序列</p>
                      <input
                        defaultValue="【完】, ---"
                        className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm text-ink outline-none transition-colors focus:border-vermilion"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* footer */}
            <div className="flex items-center justify-between border-t border-border px-6 py-4">
              <button className="text-sm text-muted-foreground transition-colors hover:text-ink">
                恢复默认
              </button>
              <div className="flex gap-3">
                <button
                  onClick={onClose}
                  className="rounded-lg border border-border px-4 py-2 text-sm text-ink transition-colors hover:bg-muted"
                >
                  取消
                </button>
                <button
                  onClick={onClose}
                  className="rounded-lg bg-ink px-4 py-2 text-sm text-paper transition-colors hover:bg-ink/90"
                >
                  保存配置
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-medium text-ink">{label}</span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
      {children}
    </div>
  )
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  hint,
  format,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange: (v: number) => void
  hint?: string
  format?: (v: number) => string
}) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-medium text-ink">{label}</span>
        <span className="font-mono text-sm text-vermilion">{format ? format(value) : value.toFixed(2)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-border accent-vermilion"
      />
      {hint && <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

function RefList({
  items,
  state,
  onToggle,
  searchPlaceholder,
}: {
  items: { id: string; name: string; meta: string; shared: boolean; disabled?: boolean; disabledNote?: string }[]
  state: Record<string, boolean>
  onToggle: (id: string) => void
  searchPlaceholder: string
}) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <div className="flex flex-1 items-center gap-2 rounded-lg border border-border bg-background px-3 py-2">
          <Search className="h-4 w-4 text-muted-foreground" />
          <input
            placeholder={searchPlaceholder}
            className="flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-muted-foreground"
          />
        </div>
        <button className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm text-ink transition-colors hover:bg-muted">
          <Plus className="h-4 w-4" />
          新增
        </button>
      </div>
      <div className="space-y-2">
        {items.map((it) => {
          const on = state[it.id]
          return (
            <button
              key={it.id}
              onClick={() => !it.disabled && onToggle(it.id)}
              disabled={it.disabled}
              className={`flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors ${
                it.disabled
                  ? "cursor-not-allowed border-border opacity-50"
                  : on
                    ? "border-vermilion/40 bg-vermilion/5"
                    : "border-border hover:border-foreground/30"
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium text-ink">{it.name}</span>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] ${
                      it.shared
                        ? "border-border bg-muted text-muted-foreground"
                        : "border-vermilion/30 bg-vermilion/5 text-vermilion"
                    }`}
                  >
                    {it.shared ? <Users className="h-2.5 w-2.5" /> : <Lock className="h-2.5 w-2.5" />}
                    {it.shared ? "共享" : "独享"}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {it.disabledNote ? it.disabledNote : it.meta}
                </p>
              </div>
              <span
                className={`flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 transition-colors ${
                  on ? "justify-end bg-vermilion" : "justify-start bg-border"
                }`}
              >
                <span className="h-4 w-4 rounded-full bg-card shadow-sm" />
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Toggle({
  label,
  desc,
  checked,
  onChange,
}: {
  label: string
  desc: string
  checked: boolean
  onChange: () => void
}) {
  return (
    <button
      onClick={onChange}
      className="flex w-full items-start gap-3 rounded-xl border border-transparent px-1 py-3 text-left transition-colors hover:border-border"
    >
      <div className="flex-1">
        <p className="text-sm font-medium text-ink">{label}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{desc}</p>
      </div>
      <span
        className={`mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 transition-colors ${
          checked ? "justify-end bg-vermilion" : "justify-start bg-border"
        }`}
      >
        <span className="h-4 w-4 rounded-full bg-card shadow-sm" />
      </span>
    </button>
  )
}
