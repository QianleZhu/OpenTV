"use client"

// 添加节点弹窗:Vercel 风格卡片网格 + 分类 tab + 名称搜索。

import { useMemo, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { Search, X } from "lucide-react"
import {
  NODE_CATALOG,
  type NodeCategory,
  type NodeTypeDef,
} from "@/lib/workflow/node-catalog"
import { CATEGORY_LABEL, PORT_COLOR, PORT_LABEL } from "./workflow-node"

const TABS: { key: NodeCategory | "all"; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "structural", label: "结构" },
  { key: "functional", label: "功能" },
  { key: "extension", label: "扩展" },
]

/// 灵感入口是唯一起点,不允许重复添加
const PICKABLE = NODE_CATALOG.filter((n) => n.type !== "inspiration_input")

function PortSummary({ node }: { node: NodeTypeDef }) {
  return (
    <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
      <span className="flex items-center gap-1">
        {node.inputs.length === 0 && <span className="opacity-60">无输入</span>}
        {node.inputs.map((p) => (
          <span key={p.name} className="flex items-center gap-0.5" title={p.name}>
            <span className="h-2 w-2 rounded-full" style={{ background: PORT_COLOR[p.type] }} />
            {PORT_LABEL[p.type]}
          </span>
        ))}
      </span>
      <span className="text-muted-foreground/50">→</span>
      <span className="flex items-center gap-1">
        {node.outputs.length === 0 && <span className="opacity-60">无输出</span>}
        {node.outputs.map((p) => (
          <span key={p.name} className="flex items-center gap-0.5" title={p.name}>
            <span className="h-2 w-2 rounded-full" style={{ background: PORT_COLOR[p.type] }} />
            {PORT_LABEL[p.type]}
          </span>
        ))}
      </span>
    </div>
  )
}

function NodeCard({
  node,
  onPick,
}: {
  node: NodeTypeDef
  onPick: () => void
}) {
  return (
    <button
      onClick={onPick}
      className="group flex flex-col gap-2 rounded-xl border border-border bg-background p-4 text-left transition-all hover:border-foreground/30 hover:shadow-[0_2px_12px_-4px_rgb(0_0_0/0.12)]"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-ink">{node.label}</span>
        <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[9px] text-muted-foreground">
          {CATEGORY_LABEL[node.category]}
        </span>
      </div>
      <p className="line-clamp-2 min-h-[2.5em] text-xs leading-relaxed text-muted-foreground">
        {node.description}
      </p>
      <div className="mt-auto border-t border-border/60 pt-2.5">
        <PortSummary node={node} />
      </div>
    </button>
  )
}

export function NodePickerDialog({
  open,
  onClose,
  onPick,
}: {
  open: boolean
  onClose: () => void
  onPick: (type: string) => void
}) {
  const [tab, setTab] = useState<NodeCategory | "all">("all")
  const [query, setQuery] = useState("")

  const visible = useMemo(
    () =>
      PICKABLE.filter(
        (n) =>
          (tab === "all" || n.category === tab) &&
          (query === "" ||
            n.label.includes(query) ||
            n.description.includes(query) ||
            n.type.includes(query.toLowerCase())),
      ),
    [tab, query],
  )

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="absolute inset-0 z-30 flex items-start justify-center bg-ink/30 p-6 pt-14 backdrop-blur-[2px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            className="flex max-h-[75%] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl"
            initial={{ y: 16, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 16, opacity: 0, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 360, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* header: search + tabs */}
            <div className="border-b border-border px-5 pt-4">
              <div className="flex items-center gap-2.5">
                <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索节点名称或功能…"
                  className="min-w-0 flex-1 bg-transparent py-1 text-sm text-ink outline-none placeholder:text-muted-foreground/60"
                />
                <button
                  onClick={onClose}
                  aria-label="关闭"
                  className="text-muted-foreground transition-colors hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-3 flex gap-5">
                {TABS.map((t) => (
                  <button
                    key={t.key}
                    onClick={() => setTab(t.key)}
                    className={`relative pb-2.5 text-xs transition-colors ${
                      tab === t.key
                        ? "text-ink"
                        : "text-muted-foreground hover:text-ink"
                    }`}
                  >
                    {t.label}
                    {tab === t.key && (
                      <motion.span
                        layoutId="node-picker-tab"
                        className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-vermilion"
                      />
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* card grid */}
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {visible.map((node) => (
                  <NodeCard
                    key={node.type}
                    node={node}
                    onPick={() => {
                      onPick(node.type)
                      onClose()
                    }}
                  />
                ))}
              </div>
              {visible.length === 0 && (
                <p className="px-3 py-10 text-center text-sm text-muted-foreground">
                  没有匹配「{query}」的节点
                </p>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
