"use client"

// 节点配置抽屉(Vercel 风格):点击节点从右侧滑出,按目录里的 configFields 声明渲染表单。
// 设计语言:小号中性标签、统一 h-9 输入框、下拉选择、复选行、克制的分区线。
// 值写进节点 data.config,由编辑器的自动保存统一落库。

/* eslint-disable @next/next/no-img-element -- 运行产物预览的 URL 来自供应商/OSS,域名不固定 */
import { useRef } from "react"
import { AnimatePresence, motion } from "motion/react"
import { AlertTriangle, Check, CircleAlert, Plus, Trash2, X } from "lucide-react"
import {
  effectiveOptions,
  getNodeType,
  type ConfigField,
  type NodeActivity,
  type PortSpec,
  type SchemaFieldRow,
} from "@/lib/workflow/node-catalog"
import {
  validateTemplate,
  type TemplateContext,
} from "@/lib/workflow/template-vars"
import type { EditorNode } from "./workflow-node"
import type { StepState } from "./use-run-events"
import { Select } from "@/components/ui/select"

/* ---------------- 基础输入样式(Vercel 语言:统一高度/圆角/聚焦态) ---------------- */

const inputCls =
  "w-full h-9 rounded-md border border-border bg-background px-3 text-sm text-ink outline-none transition-colors placeholder:text-muted-foreground/50 hover:border-foreground/25 focus:border-foreground/40"

/* ---------------- schemaFields:结构化输出的字段定义编辑器 ---------------- */

const SCHEMA_TYPE_OPTIONS = [
  { value: "string", label: "文本" },
  { value: "number", label: "数字" },
  { value: "boolean", label: "布尔" },
  { value: "array", label: "数组" },
  { value: "object", label: "对象" },
  { value: "json", label: "任意 JSON" },
]

const emptyRow = (): SchemaFieldRow => ({ key: "", type: "string", description: "" })

const miniInputCls =
  "h-8 min-w-0 rounded-md border border-border bg-card px-2.5 text-xs text-ink outline-none transition-colors placeholder:text-muted-foreground/50 hover:border-foreground/25 focus:border-foreground/40"

// 描述行:无边框、透明底,读作卡片内的说明文字(hover/聚焦才浮现边框),减少「框套框」的割裂感
const descInputCls =
  "mt-1 h-7 w-full rounded-md border border-transparent bg-transparent px-2.5 text-xs text-foreground/65 outline-none transition-colors placeholder:text-muted-foreground/40 hover:border-border focus:border-foreground/40 focus:bg-card"

/// 类型专属子结构(递归):对象展开子字段,数组展开元素定义;标量与任意 JSON 无子结构。
function SchemaTypeBody({
  node,
  onChange,
}: {
  node: SchemaFieldRow
  onChange: (node: SchemaFieldRow) => void
}) {
  if (node.type === "object") {
    return (
      <div className="mt-1.5 border-l-2 border-border pl-2.5">
        <SchemaFieldList
          rows={node.fields ?? []}
          onChange={(fields) => onChange({ ...node, fields })}
        />
      </div>
    )
  }
  if (node.type === "array") {
    const item = node.items ?? emptyRow()
    return (
      <div className="mt-1.5 rounded-md border border-dashed border-border p-2">
        <div className="flex items-center gap-2">
          <span className="shrink-0 text-[11px] text-muted-foreground">元素类型</span>
          <div className="w-28">
            <Select
              value={item.type}
              options={SCHEMA_TYPE_OPTIONS}
              onChange={(v) =>
                onChange({ ...node, items: { ...item, type: v as SchemaFieldRow["type"] } })
              }
            />
          </div>
        </div>
        {/* 元素本身若是对象/数组,继续向下递归 */}
        <SchemaTypeBody node={item} onChange={(items) => onChange({ ...node, items })} />
      </div>
    )
  }
  return null
}

/// 一组具名字段(顶层与对象的子字段共用);每行 = 键名 + 类型 + 含义,按类型递归展开。
function SchemaFieldList({
  rows,
  onChange,
}: {
  rows: SchemaFieldRow[]
  onChange: (rows: SchemaFieldRow[]) => void
}) {
  const update = (i: number, next: SchemaFieldRow) =>
    onChange(rows.map((row, idx) => (idx === i ? next : row)))
  const remove = (i: number) => onChange(rows.filter((_, idx) => idx !== i))

  return (
    <div className="flex flex-col gap-1.5">
      {rows.length === 0 && (
        <p className="rounded-md border border-dashed border-border px-3 py-2.5 text-center text-xs text-muted-foreground">
          还没有字段
        </p>
      )}
      {rows.map((row, i) => (
        <div key={i} className="rounded-md border border-border bg-background p-2">
          <div className="flex items-center gap-1.5">
            <input
              value={row.key}
              onChange={(e) => update(i, { ...row, key: e.target.value })}
              placeholder="字段名"
              className={`${miniInputCls} flex-1 font-mono`}
            />
            <div className="w-24 shrink-0">
              <Select
                value={row.type}
                options={SCHEMA_TYPE_OPTIONS}
                onChange={(v) => update(i, { ...row, type: v as SchemaFieldRow["type"] })}
              />
            </div>
            <button
              onClick={() => remove(i)}
              aria-label="删除字段"
              className="shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-vermilion"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
          <input
            value={row.description}
            onChange={(e) => update(i, { ...row, description: e.target.value })}
            placeholder="含义说明(引导模型如何填这个字段)"
            className={descInputCls}
          />
          <SchemaTypeBody node={row} onChange={(next) => update(i, next)} />
        </div>
      ))}
      <button
        onClick={() => onChange([...rows, emptyRow()])}
        className="inline-flex items-center justify-center gap-1.5 rounded-md border border-dashed border-border py-1.5 text-xs text-foreground/70 transition-colors hover:border-foreground/30 hover:text-ink"
      >
        <Plus className="h-3.5 w-3.5" />
        添加字段
      </button>
    </div>
  )
}

/// schemaFields 字段的入口:顶层就是一组具名字段(输出对象的属性)。
function SchemaFieldsEditor({
  rows,
  onChange,
}: {
  rows: SchemaFieldRow[]
  onChange: (rows: SchemaFieldRow[]) => void
}) {
  return <SchemaFieldList rows={rows} onChange={onChange} />
}

/* ---------------- 可注入模板文本框(变量提示 + 语法检查) ---------------- */

const ISSUE_STYLE = {
  error: { cls: "text-vermilion", Icon: CircleAlert },
  warning: { cls: "text-[oklch(0.62_0.13_70)]", Icon: AlertTriangle },
} as const

/// 支持 {{}} 注入的多行文本:下方列出可插入变量(点击插入到光标处)并实时校验语法。
function TemplateTextarea({
  value,
  placeholder,
  ctx,
  onChange,
}: {
  value: string
  placeholder?: string
  ctx: TemplateContext | null
  onChange: (value: string) => void
}) {
  const ref = useRef<HTMLTextAreaElement>(null)

  const insert = (expr: string) => {
    const token = `{{${expr}}}`
    const el = ref.current
    if (!el) {
      onChange(value + token)
      return
    }
    const start = el.selectionStart ?? value.length
    const end = el.selectionEnd ?? value.length
    onChange(value.slice(0, start) + token + value.slice(end))
    requestAnimationFrame(() => {
      el.focus()
      const pos = start + token.length
      el.setSelectionRange(pos, pos)
    })
  }

  const issues = ctx ? validateTemplate(value, ctx) : []

  return (
    <div>
      <textarea
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={4}
        className={`${inputCls} h-auto resize-none py-2 font-mono leading-relaxed`}
      />

      {ctx && ctx.vars.length > 0 && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          <span className="mr-0.5 text-[10px] text-muted-foreground">插入变量</span>
          {ctx.vars.map((v) => (
            <button
              key={v.expr}
              onClick={() => insert(v.expr)}
              title={v.label}
              className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-foreground/70 transition-colors hover:border-foreground/30 hover:text-ink"
            >
              {`{{${v.expr}}}`}
            </button>
          ))}
        </div>
      )}

      {ctx && !ctx.hasInput && (
        <p className="mt-1 text-[10px] text-muted-foreground">
          input 端口尚未连接上游,连上后可注入其字段
        </p>
      )}

      {issues.map((issue, i) => {
        const meta = ISSUE_STYLE[issue.level]
        return (
          <p key={i} className={`mt-1 flex items-center gap-1 text-[11px] ${meta.cls}`}>
            <meta.Icon className="h-3 w-3 shrink-0" />
            {issue.message}
          </p>
        )
      })}
    </div>
  )
}

function FieldControl({
  field,
  value,
  config,
  templateCtx,
  onChange,
}: {
  field: ConfigField
  value: unknown
  config: Record<string, unknown>
  templateCtx?: TemplateContext | null
  onChange: (value: unknown) => void
}) {
  switch (field.kind) {
    case "textarea":
      if (field.templated) {
        return (
          <TemplateTextarea
            value={typeof value === "string" ? value : ""}
            placeholder={field.placeholder}
            ctx={templateCtx ?? null}
            onChange={onChange}
          />
        )
      }
      return (
        <textarea
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          rows={4}
          className={`${inputCls} h-auto resize-none py-2 leading-relaxed`}
        />
      )

    case "number":
      return (
        <div className="flex items-center gap-2">
          <input
            type="number"
            value={typeof value === "number" ? value : (field.default as number) ?? 0}
            onChange={(e) => onChange(Number(e.target.value))}
            min={field.min}
            max={field.max}
            step={field.step}
            className={`${inputCls} w-24 tabular-nums`}
          />
          {field.min !== undefined && field.max !== undefined && (
            <span className="text-xs text-muted-foreground">
              {field.min} – {field.max}
            </span>
          )}
        </div>
      )

    case "boolean":
      return (
        <button
          onClick={() => onChange(!value)}
          role="switch"
          aria-checked={Boolean(value)}
          className={`relative h-5 w-9 rounded-full transition-colors ${
            value ? "bg-ink" : "bg-muted"
          }`}
        >
          <span
            className={`absolute top-0.5 h-4 w-4 rounded-full bg-paper shadow-sm transition-all ${
              value ? "left-[18px]" : "left-0.5"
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

    case "multiselect": {
      const selected = Array.isArray(value) ? (value as string[]) : []
      const toggle = (v: string) =>
        onChange(
          selected.includes(v)
            ? selected.filter((s) => s !== v)
            : [...selected, v],
        )
      return (
        <div className="overflow-hidden rounded-md border border-border">
          {effectiveOptions(field, config).map((option, i) => {
            const active = selected.includes(option.value)
            return (
              <button
                key={option.value}
                onClick={() => toggle(option.value)}
                className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm transition-colors hover:bg-accent/60 ${
                  i > 0 ? "border-t border-border" : ""
                } ${active ? "text-ink" : "text-foreground/70"}`}
              >
                {option.label}
                <span
                  className={`flex h-4 w-4 items-center justify-center rounded border transition-colors ${
                    active
                      ? "border-ink bg-ink text-paper"
                      : "border-border bg-background"
                  }`}
                >
                  {active && <Check className="h-3 w-3" />}
                </span>
              </button>
            )
          })}
        </div>
      )
    }

    case "schemaFields":
      return (
        <SchemaFieldsEditor
          rows={Array.isArray(value) ? (value as SchemaFieldRow[]) : []}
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
          className={inputCls}
        />
      )
  }
}

/* ---------------- 运行结果 ---------------- */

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

const asText = (value: unknown) =>
  typeof value === "string" ? value : JSON.stringify(value, null, 2)

/// 执行过程时间线:把 Agent 循环的每一步(调了哪个工具、入参→返回、本步文本)摊开,
/// 让「模型在做什么」实时可见,而不是黑盒等一个最终结果。
function ActivityTimeline({ activities }: { activities: NodeActivity[] }) {
  return (
    <div className="mb-4">
      <h4 className="mb-2 text-xs font-medium text-foreground/70">执行过程</h4>
      <ol className="flex flex-col gap-2">
        {activities.map((activity, i) => (
          <li key={i} className="rounded-md border border-border bg-background p-2.5">
            <div className="mb-1.5 flex items-center gap-2">
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-ink text-[9px] font-medium text-paper">
                {activity.step}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {activity.tools.length > 0 ? `调用 ${activity.tools.length} 个工具` : "推理"}
              </span>
            </div>

            {activity.tools.map((tool, ti) => (
              <div key={ti} className="mb-1.5 last:mb-0">
                <span className="inline-block rounded border border-border bg-accent/60 px-1.5 py-0.5 font-mono text-[10px] text-ink">
                  {tool.name}
                </span>
                <pre className="mt-1 max-h-24 overflow-auto rounded-md border border-border bg-card px-2.5 py-1.5 text-[10px] leading-relaxed text-foreground/70">
                  ← {asText(tool.input)}
                </pre>
                {tool.output !== undefined && (
                  <pre className="mt-1 max-h-24 overflow-auto rounded-md border border-border bg-card px-2.5 py-1.5 text-[10px] leading-relaxed text-foreground/70">
                    → {asText(tool.output)}
                  </pre>
                )}
              </div>
            ))}

            {activity.text && (
              <p className="whitespace-pre-wrap text-[11px] leading-relaxed text-foreground/80">
                {activity.text}
              </p>
            )}
          </li>
        ))}
      </ol>
    </div>
  )
}

const SCHEMA_TYPE_LABEL: Record<string, string> = Object.fromEntries(
  SCHEMA_TYPE_OPTIONS.map((o) => [o.value, o.label]),
)

/// 只读展示固定形状节点声明的输出结构,让人一眼看到它吐什么字段。
/// 可编辑的输出结构(Agent / Interface)走 schemaFields 配置字段,不在这里重复。
function OutputSchemaSection({ ports }: { ports: PortSpec[] }) {
  const withSchema = ports.filter((p) => p.schema && p.schema.length > 0)
  if (withSchema.length === 0) return null

  return (
    <div className="border-t border-border px-5 py-4">
      <h4 className="mb-2 text-xs font-medium text-foreground/70">输出结构</h4>
      {withSchema.map((port) => (
        <div key={port.name} className="mb-3 last:mb-0">
          <p className="mb-1.5 font-mono text-[10px] text-muted-foreground">{port.name}</p>
          <div className="flex flex-col gap-1.5">
            {port.schema!.map((row) => (
              <div key={row.key} className="flex items-baseline gap-2 text-xs">
                <span className="shrink-0 font-mono text-ink">{row.key}</span>
                <span className="shrink-0 text-[10px] text-muted-foreground">
                  {SCHEMA_TYPE_LABEL[row.type] ?? row.type}
                </span>
                {row.description && (
                  <span className="truncate text-foreground/60">{row.description}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function StepResult({ step }: { step: StepState }) {
  const meta = STEP_STATUS_LABEL[step.status] ?? STEP_STATUS_LABEL.pending
  const output =
    step.output && typeof step.output === "object"
      ? (step.output as Record<string, unknown>)
      : null
  const activities = step.activities ?? []

  return (
    <div className="border-t border-border px-5 py-4">
      <div className="mb-3 flex items-center justify-between">
        <h4 className="text-xs font-medium text-foreground/70">运行结果</h4>
        <span className={`text-xs font-medium ${meta.cls}`}>{meta.text}</span>
      </div>

      {step.error && (
        <p className="mb-3 rounded-md border border-vermilion/25 bg-vermilion/8 px-3 py-2 text-xs leading-relaxed text-vermilion">
          {step.error}
        </p>
      )}

      {activities.length > 0 && <ActivityTimeline activities={activities} />}

      {output && (
        <div className="flex flex-col gap-3">
          {Object.entries(output).map(([port, value]) => (
            <div key={port}>
              <p className="mb-1.5 font-mono text-[10px] text-muted-foreground">{port}</p>
              {isImageLike(port, value) ? (
                <img
                  src={value.url}
                  alt={port}
                  className="max-h-40 w-full rounded-md border border-border object-cover"
                />
              ) : (
                <pre className="max-h-40 overflow-auto rounded-md border border-border bg-background px-3 py-2 text-[11px] leading-relaxed text-foreground/80">
                  {asText(value)}
                </pre>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/* ---------------- 抽屉主体 ---------------- */

export function NodeConfigDrawer({
  node,
  step,
  templateCtx,
  onClose,
  onConfigChange,
  onDelete,
}: {
  node: EditorNode | null
  step?: StepState | null
  templateCtx?: TemplateContext | null
  onClose: () => void
  onConfigChange: (nodeId: string, name: string, value: unknown) => void
  onDelete: (nodeId: string) => void
}) {
  const def = node && getNodeType(node.data.nodeType)
  const fields = def?.configFields ?? []
  const config = node?.data.config ?? {}
  // 条件显隐:showWhen 字段仅当其依赖字段等于指定值时才展示(如仅在开启 JSON 输出后显示 schema 编辑器)
  const visibleFields = fields.filter(
    (f) => !f.showWhen || config[f.showWhen.field] === f.showWhen.equals,
  )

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
          <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="font-heading text-base font-medium text-ink">{def.label}</h3>
                <span className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                  {node.data.nodeType}
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                {def.description}
              </p>
            </div>
            <button
              onClick={onClose}
              aria-label="关闭配置"
              className="shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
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
              <div className="flex flex-col gap-4">
                {visibleFields.map((field) => {
                  const value = node.data.config?.[field.name]
                  const missing =
                    field.required &&
                    (value === undefined || value === null || value === "")
                  return (
                    <label key={field.name} className="block">
                      <span className="mb-1.5 flex items-baseline justify-between">
                        <span className="text-[13px] font-medium text-ink">
                          {field.label}
                          {field.required && (
                            <span className="ml-0.5 text-vermilion">*</span>
                          )}
                        </span>
                        {missing && (
                          <span className="text-[10px] text-vermilion">必填</span>
                        )}
                      </span>
                      <FieldControl
                        field={field}
                        value={value}
                        config={node.data.config ?? {}}
                        templateCtx={templateCtx}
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

          {/* 固定形状节点的输出结构(只读) */}
          <OutputSchemaSection ports={def.outputs} />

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
