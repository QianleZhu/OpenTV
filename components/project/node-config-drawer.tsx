"use client"

// 节点配置抽屉:点击节点从右侧滑出,按目录里的 configFields 声明渲染表单。
// 值写进节点 data.config,由编辑器的自动保存统一落库。

import { AnimatePresence, motion } from "motion/react"
import { Trash2, X } from "lucide-react"
import {
  getNodeType,
  type ConfigField,
} from "@/lib/workflow/node-catalog"
import { CATEGORY_LABEL, type EditorNode } from "./workflow-node"

function FieldControl({
  field,
  value,
  onChange,
}: {
  field: ConfigField
  value: unknown
  onChange: (value: unknown) => void
}) {
  const base =
    "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-ink outline-none transition-colors focus:border-vermilion placeholder:text-muted-foreground/50"

  switch (field.kind) {
    case "textarea":
      return (
        <textarea
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          rows={4}
          className={`${base} resize-none leading-relaxed`}
        />
      )
    case "number":
      return (
        <div className="flex items-center gap-3">
          <input
            type="range"
            value={typeof value === "number" ? value : (field.default as number) ?? 0}
            onChange={(e) => onChange(Number(e.target.value))}
            min={field.min}
            max={field.max}
            step={field.step}
            className="flex-1 accent-[var(--color-vermilion)]"
          />
          <input
            type="number"
            value={typeof value === "number" ? value : (field.default as number) ?? 0}
            onChange={(e) => onChange(Number(e.target.value))}
            min={field.min}
            max={field.max}
            step={field.step}
            className={`${base} w-20 text-center tabular-nums`}
          />
        </div>
      )
    case "boolean":
      return (
        <button
          onClick={() => onChange(!value)}
          role="switch"
          aria-checked={Boolean(value)}
          className={`relative h-6 w-11 rounded-full transition-colors ${
            value ? "bg-vermilion" : "bg-muted"
          }`}
        >
          <span
            className={`absolute top-0.5 h-5 w-5 rounded-full bg-paper shadow transition-transform ${
              value ? "translate-x-5.5 left-0" : "left-0.5"
            }`}
          />
        </button>
      )
    case "select":
      return (
        <div className="flex flex-wrap gap-1.5">
          {(field.options ?? []).map((option) => (
            <button
              key={option.value}
              onClick={() => onChange(option.value)}
              className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                value === option.value
                  ? "border-ink bg-ink text-paper"
                  : "border-border bg-card text-muted-foreground hover:text-ink"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      )
    case "text":
    case "assetRef":
    default:
      return (
        <input
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          className={base}
        />
      )
  }
}

export function NodeConfigDrawer({
  node,
  onClose,
  onConfigChange,
  onDelete,
}: {
  node: EditorNode | null
  onClose: () => void
  onConfigChange: (nodeId: string, name: string, value: unknown) => void
  onDelete: (nodeId: string) => void
}) {
  const def = node && getNodeType(node.data.nodeType)
  const fields = def?.configFields ?? []

  return (
    <AnimatePresence>
      {node && def && (
        <motion.aside
          key={node.id}
          initial={{ x: 40, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: 40, opacity: 0 }}
          transition={{ type: "spring", stiffness: 380, damping: 34 }}
          className="absolute inset-y-0 right-0 z-20 flex w-80 flex-col border-l border-border bg-card shadow-xl"
        >
          {/* header */}
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <div className="min-w-0">
              <h3 className="font-heading text-base font-medium text-ink">{def.label}</h3>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {CATEGORY_LABEL[def.category]}节点 · {node.data.nodeType}
              </p>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                {def.description}
              </p>
            </div>
            <button
              onClick={onClose}
              aria-label="关闭配置"
              className="text-muted-foreground hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* fields */}
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {fields.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                此节点无可配置参数
              </p>
            ) : (
              <div className="flex flex-col gap-5">
                {fields.map((field) => {
                  const value = node.data.config?.[field.name]
                  const missing =
                    field.required &&
                    (value === undefined || value === null || value === "")
                  return (
                    <label key={field.name} className="block">
                      <span className="mb-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                        {field.label}
                        {field.required && <span className="text-vermilion">*</span>}
                        {missing && (
                          <span className="text-[10px] text-vermilion">必填</span>
                        )}
                      </span>
                      <FieldControl
                        field={field}
                        value={value}
                        onChange={(v) => onConfigChange(node.id, field.name, v)}
                      />
                    </label>
                  )
                })}
              </div>
            )}
          </div>

          {/* footer */}
          {node.data.nodeType !== "inspiration_input" && (
            <div className="border-t border-border px-5 py-3">
              <button
                onClick={() => onDelete(node.id)}
                className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-vermilion"
              >
                <Trash2 className="h-3.5 w-3.5" />
                删除此节点
              </button>
            </div>
          )}
        </motion.aside>
      )}
    </AnimatePresence>
  )
}
