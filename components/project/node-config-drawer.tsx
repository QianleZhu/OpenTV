"use client"

// 节点配置抽屉:点击节点从右侧滑出,按目录里的 configFields 声明渲染表单。
// 值写进节点 data.config,由编辑器的自动保存统一落库。

/* eslint-disable @next/next/no-img-element -- 运行产物预览的 URL 来自桩/未来的 OSS,域名不固定 */
import { AnimatePresence, motion } from "motion/react"
import { Trash2, X } from "lucide-react"
import {
  effectiveOptions,
  getNodeType,
  type ConfigField,
} from "@/lib/workflow/node-catalog"
import { CATEGORY_LABEL, type EditorNode } from "./workflow-node"
import type { StepState } from "./use-run-events"
import { Select } from "@/components/ui/select"

const STEP_STATUS_LABEL: Record<string, { text: string; cls: string }> = {
  pending: { text: "等待执行", cls: "text-muted-foreground" },
  running: { text: "执行中…", cls: "text-vermilion" },
  succeeded: { text: "已完成", cls: "text-[oklch(0.5_0.13_155)]" },
  failed: { text: "失败", cls: "text-[oklch(0.55_0.2_25)]" },
  skipped: { text: "已跳过", cls: "text-muted-foreground" },
}

const IMAGE_PORTS = new Set(["image", "cover"])

/// 图片预览判定:URL 带图片扩展名,或端口本身就是图片端口(真实生成的 URL 常无扩展名)
function isImageLike(port: string, value: unknown): value is { url: string } {
  if (!value || typeof value !== "object") return false
  const url = (value as { url?: unknown }).url
  if (typeof url !== "string") return false
  if (/\.(png|jpe?g|webp|gif)(\?|$)/i.test(url)) return true
  return IMAGE_PORTS.has(port) && /^(https?:\/\/|\/)/.test(url)
}

/// 运行结果:该节点本次运行的状态、产物(图片带预览)与错误
function StepResult({ step }: { step: StepState }) {
  const meta = STEP_STATUS_LABEL[step.status] ?? STEP_STATUS_LABEL.pending
  const output =
    step.output && typeof step.output === "object"
      ? (step.output as Record<string, unknown>)
      : null

  return (
    <div className="border-t border-border px-5 py-4">
      <div className="mb-3 flex items-center justify-between">
        <h4 className="text-xs tracking-[0.1em] text-muted-foreground">运行结果</h4>
        <span className={`text-xs font-medium ${meta.cls}`}>{meta.text}</span>
      </div>

      {step.error && (
        <p className="mb-3 rounded-lg border border-vermilion/25 bg-vermilion/8 px-3 py-2 text-xs leading-relaxed text-vermilion">
          {step.error}
        </p>
      )}

      {output && (
        <div className="flex flex-col gap-3">
          {Object.entries(output).map(([port, value]) => (
            <div key={port}>
              <p className="mb-1.5 text-[10px] text-muted-foreground">{port}</p>
              {isImageLike(port, value) ? (
                <img
                  src={value.url}
                  alt={port}
                  className="max-h-40 w-full rounded-lg border border-border object-cover"
                />
              ) : (
                <pre className="max-h-40 overflow-auto rounded-lg border border-border bg-background px-3 py-2 text-[11px] leading-relaxed text-foreground/80">
                  {typeof value === "string" ? value : JSON.stringify(value, null, 2)}
                </pre>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function FieldControl({
  field,
  value,
  config,
  onChange,
}: {
  field: ConfigField
  value: unknown
  config: Record<string, unknown>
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
        <Select
          value={typeof value === "string" ? value : undefined}
          options={effectiveOptions(field, config)}
          onChange={onChange}
        />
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
  step,
  onClose,
  onConfigChange,
  onDelete,
}: {
  node: EditorNode | null
  step?: StepState | null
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
                        config={node.data.config ?? {}}
                        onChange={(v) => {
                          onConfigChange(node.id, field.name, v)
                          // 联动重置:父字段变化时,依赖它的字段若当前值不在新档位里,
                          // 重置为新档位的第一项(约定为默认值)
                          for (const dependent of fields) {
                            if (dependent.dependsOn !== field.name) continue
                            const options =
                              dependent.optionsByValue?.[String(v)] ?? []
                            const current = node.data.config?.[dependent.name]
                            if (!options.some((o) => o.value === current)) {
                              onConfigChange(
                                node.id,
                                dependent.name,
                                options[0]?.value,
                              )
                            }
                          }
                        }}
                      />
                    </label>
                  )
                })}
              </div>
            )}
          </div>

          {/* run result */}
          {step && <StepResult step={step} />}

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
