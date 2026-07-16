"use client"

// 节点「配置」弹窗(双击节点打开):居中 modal,编辑节点参数。
// v0 观感:半透明遮罩 + 轻模糊、居中卡片弹入、Esc 关闭、footer 完成/删除。
// 字段渲染 + 模板注入 + 内容库绑定的逻辑全部沿用原 node-config-drawer,不改行为;
// 仅把红色语义从旧的 vermilion 归正为 destructive。

import { useEffect, useRef, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { AlertTriangle, Check, CircleAlert, Film, Music, Trash2, X } from "lucide-react"
import {
  effectiveOptions,
  getNodeType,
  type ConfigField,
  type PortSpec,
  type SchemaFieldRow,
} from "@/lib/workflow/node-catalog"
import { validateTemplate, type TemplateContext } from "@/lib/workflow/template-vars"
import { selectSchemaAtPath } from "@/lib/content/select"
import { SchemaFieldsEditor, SCHEMA_TYPE_OPTIONS } from "./schema-fields-editor"
import type { EditorNode } from "./workflow-node"
import { Select } from "@/components/ui/select"

// 拆成「无宽度基类」+ 默认满宽,数字/拉动条这类窄控件复用基类另配宽度,
// 避免 `w-full ... w-24` 因同优先级、CSS 顺序而让窄宽失效(输入框被撑满)。
const inputBase =
  "h-9 rounded-md border border-border bg-background px-3 text-sm text-ink outline-none transition-colors placeholder:text-muted-foreground/50 hover:border-foreground/25 focus:border-foreground/40"
const inputCls = `${inputBase} w-full`

const ISSUE_STYLE = {
  error: { cls: "text-destructive", Icon: CircleAlert },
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

/* ---------------- contentRef:绑定内容库对象(content_input 用) ---------------- */

type ContentPick = { id: string; name: string; kind: string | null }

/// 选内容对象 + 路径 + 是否迭代;选定后把所选切片的 schema 快照进 config.outputSchema,
/// 下游据此感知字段。写入 contentObjectId / selectorPath / iterate / outputSchema 四个键。
function ContentRefControl({
  projectId,
  config,
  onSet,
}: {
  projectId: string
  config: Record<string, unknown>
  onSet: (name: string, value: unknown) => void
}) {
  const contentObjectId = typeof config.contentObjectId === "string" ? config.contentObjectId : ""
  const selectorPath = typeof config.selectorPath === "string" ? config.selectorPath : ""
  const iterate = config.iterate === true

  const [items, setItems] = useState<ContentPick[]>([])
  const [schema, setSchema] = useState<SchemaFieldRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  // 内容库列表
  useEffect(() => {
    let alive = true
    fetch(`/api/projects/${projectId}/content`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((p: { items: ContentPick[] }) => alive && setItems(p.items))
      .catch(() => alive && setError("内容库加载失败"))
    return () => {
      alive = false
    }
  }, [projectId])

  // 绑定对象的 schema:对象变化时取一次,并按当前 path/iterate 快照 outputSchema
  useEffect(() => {
    if (!contentObjectId) return // 未绑定时不设 state;path/iterate UI 已隐藏,残留 schema 不被使用
    let alive = true
    fetch(`/api/projects/${projectId}/content/${contentObjectId}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((p: { item: { schema: SchemaFieldRow[] } }) => {
        if (!alive) return
        setSchema(p.item.schema)
        onSet("outputSchema", selectSchemaAtPath(p.item.schema, selectorPath, iterate))
      })
      .catch(() => alive && setError("内容 schema 加载失败"))
    return () => {
      alive = false
    }
    // 仅在对象变化时重取 schema;path/iterate 变化用缓存 schema 重算(下方 handler)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, contentObjectId])

  const setPath = (path: string) => {
    onSet("selectorPath", path)
    onSet("outputSchema", schema ? selectSchemaAtPath(schema, path, iterate) : [])
  }
  const setIterate = (iter: boolean) => {
    onSet("iterate", iter)
    onSet("outputSchema", schema ? selectSchemaAtPath(schema, selectorPath, iter) : [])
  }

  const fieldCount = schema ? selectSchemaAtPath(schema, selectorPath, iterate).length : 0

  return (
    <div className="flex flex-col gap-2">
      <Select
        value={contentObjectId || undefined}
        options={items.map((i) => ({
          value: i.id,
          label: i.kind ? `${i.name} · ${i.kind}` : i.name,
        }))}
        onChange={(v) => {
          // 换对象时重置路径与迭代——旧路径对新对象通常不成立;
          // outputSchema 由 schema 加载 effect 按重置后的 path/iterate 重新快照
          onSet("contentObjectId", v || undefined)
          onSet("selectorPath", "")
          onSet("iterate", false)
        }}
      />
      {items.length === 0 && !error && (
        <p className="text-[11px] text-muted-foreground">内容库还没有内容对象,先去内容库新建</p>
      )}
      {error && <p className="text-[11px] text-destructive">{error}</p>}

      {contentObjectId && (
        <>
          <input
            value={selectorPath}
            onChange={(e) => setPath(e.target.value)}
            placeholder="选择路径,如 chapters(留空取整份)"
            className={inputCls}
          />
          <label className="flex items-center justify-between py-0.5">
            <span className="text-[13px] text-ink">逐项迭代(数组按运行参数取一项)</span>
            <button
              onClick={() => setIterate(!iterate)}
              role="switch"
              aria-checked={iterate}
              className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${iterate ? "bg-ink" : "bg-muted"}`}
            >
              <span
                className={`absolute top-0.5 h-4 w-4 rounded-full bg-paper shadow-sm transition-all ${iterate ? "left-[18px]" : "left-0.5"}`}
              />
            </button>
          </label>
          <p className="text-[11px] text-muted-foreground">
            输出结构:{fieldCount > 0 ? `${fieldCount} 个字段(下游可注入)` : "无字段提示(标量/整体)"}
          </p>
        </>
      )}
    </div>
  )
}

/* ---------------- assetRef:绑定素材库素材(素材节点用) ---------------- */

type AssetPick = { id: string; kind: string; url: string | null; source: string; createdAt: string }

const ASSET_KIND_LABEL: Record<"image" | "audio" | "video", string> = {
  image: "图片",
  audio: "音频",
  video: "视频",
}

/// 从素材库选一件素材(按 assetKind 过滤),写入 config.assetId。
/// 选择即预览:图片=缩略图网格 + 已选大图;音/视频=每项自带播放器(不试听没法选音色)。
function AssetRefControl({
  projectId,
  assetKind,
  config,
  onSet,
}: {
  projectId: string
  assetKind: "image" | "audio" | "video"
  config: Record<string, unknown>
  onSet: (name: string, value: unknown) => void
}) {
  const selectedId = typeof config.assetId === "string" ? config.assetId : ""
  const [items, setItems] = useState<AssetPick[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    fetch(`/api/projects/${projectId}/assets`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((p: { items: AssetPick[] }) => alive && setItems(p.items.filter((a) => a.kind === assetKind)))
      .catch(() => alive && setError("素材库加载失败"))
    return () => {
      alive = false
    }
  }, [projectId, assetKind])

  const label = ASSET_KIND_LABEL[assetKind]
  const selected = items.find((a) => a.id === selectedId)

  // 选中即快照 url 进 config(assetUrl),画布节点据此直接渲染预览(与 contentRef 快照 outputSchema 同模式)。
  // 运行时解析仍以 assetId 查库为准,assetUrl 只服务预览。
  const pick = (a: AssetPick) => {
    onSet("assetId", a.id)
    onSet("assetUrl", a.url)
  }
  // 老图回填:已绑定但缺 assetUrl(该字段引入前绑的),打开弹窗时补上
  useEffect(() => {
    if (selected && config.assetUrl !== selected.url) onSet("assetUrl", selected.url)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.url])

  if (error) return <p className="text-[11px] text-destructive">{error}</p>
  if (items.length === 0) {
    return (
      <p className="text-[11px] text-muted-foreground">
        素材库暂无{label}素材——先在工作流生成后「保存到素材库」
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      {/* 已选素材:渲染出来让人确认绑对了(图=大图,音=播放器,视频=播放器) */}
      {selected?.url && (
        <div className="rounded-md border border-vermilion/40 bg-vermilion/5 p-2">
          <p className="mb-1.5 text-[10px] font-medium text-vermilion">已选{label}</p>
          {assetKind === "image" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={selected.url} alt="已选素材" className="max-h-40 w-fit rounded-md border border-border object-contain" />
          ) : assetKind === "video" ? (
            <video src={selected.url} controls preload="metadata" className="max-h-40 w-full rounded-md border border-border" />
          ) : (
            <audio src={selected.url} controls preload="metadata" className="h-8 w-full" />
          )}
        </div>
      )}

      <div className="max-h-56 overflow-y-auto rounded-md border border-border bg-background p-1.5">
        {assetKind === "image" ? (
          <div className="grid grid-cols-3 gap-1.5">
            {items.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => pick(a)}
                title={`${a.source} · ${a.createdAt.slice(0, 10)}`}
                className={`relative aspect-square overflow-hidden rounded-md border-2 transition-colors ${
                  a.id === selectedId ? "border-vermilion" : "border-transparent hover:border-foreground/20"
                }`}
              >
                {a.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={a.url} alt="" className="h-full w-full object-cover" />
                ) : (
                  <span className="flex h-full w-full items-center justify-center text-[9px] text-muted-foreground">
                    无预览
                  </span>
                )}
                {a.id === selectedId && (
                  <span className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-vermilion text-paper">
                    <Check className="h-2.5 w-2.5" />
                  </span>
                )}
              </button>
            ))}
          </div>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {items.map((a) => (
              // 播放器不能嵌进按钮(交互套交互),行 = 选择按钮 + 独立播放器
              <li
                key={a.id}
                className={`rounded-md border transition-colors ${
                  a.id === selectedId ? "border-vermilion bg-vermilion/5" : "border-border hover:border-foreground/20"
                }`}
              >
                <button
                  type="button"
                  onClick={() => pick(a)}
                  className={`flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs ${
                    a.id === selectedId ? "text-ink" : "text-foreground/80"
                  }`}
                >
                  {assetKind === "audio" ? (
                    <Music className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Film className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="min-w-0 flex-1 truncate">
                    {label} · {a.source} · {a.createdAt.slice(0, 10)}
                  </span>
                  {a.id === selectedId && <Check className="h-3.5 w-3.5 shrink-0 text-vermilion" />}
                </button>
                {/* 试听/预览:不听怎么知道选哪个音色 */}
                {a.url &&
                  (assetKind === "audio" ? (
                    <audio src={a.url} controls preload="none" className="h-8 w-full px-1.5 pb-1.5" />
                  ) : (
                    <video src={a.url} controls preload="none" className="max-h-28 w-full px-1.5 pb-1.5" />
                  ))}
              </li>
            ))}
          </ul>
        )}
      </div>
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
            className={`${inputBase} w-24 tabular-nums`}
          />
          {field.min !== undefined && field.max !== undefined && (
            <span className="whitespace-nowrap text-xs text-muted-foreground">
              {field.min} – {field.max}
            </span>
          )}
        </div>
      )

    case "slider": {
      const min = field.min ?? 0
      const max = field.max ?? 1
      const step = field.step ?? 0.1
      const current = typeof value === "number" ? value : (field.default as number) ?? min
      return (
        <div className="flex items-center gap-3">
          <input
            type="range"
            value={current}
            onChange={(e) => onChange(Number(e.target.value))}
            min={min}
            max={max}
            step={step}
            className="flex-1 cursor-pointer accent-vermilion"
          />
          <span className="w-10 shrink-0 text-right font-mono text-sm tabular-nums text-ink">
            {current}
          </span>
        </div>
      )
    }

    case "boolean":
      return (
        <button
          onClick={() => onChange(!value)}
          role="switch"
          aria-checked={Boolean(value)}
          className={`relative h-5 w-9 rounded-full transition-colors ${value ? "bg-ink" : "bg-muted"}`}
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
        onChange(selected.includes(v) ? selected.filter((s) => s !== v) : [...selected, v])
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
                    active ? "border-ink bg-ink text-paper" : "border-border bg-background"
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

const SCHEMA_TYPE_LABEL: Record<string, string> = Object.fromEntries(
  SCHEMA_TYPE_OPTIONS.map((o) => [o.value, o.label]),
)

/// 只读展示固定形状节点声明的输出结构,让人一眼看到它吐什么字段。
function OutputSchemaSection({ ports }: { ports: PortSpec[] }) {
  const withSchema = ports.filter((p) => p.schema && p.schema.length > 0)
  if (withSchema.length === 0) return null

  return (
    <div className="mt-6 border-t border-border pt-5">
      <h4 className="mb-2 text-xs font-medium text-foreground/70">输出结构</h4>
      {withSchema.map((port) => (
        <div key={port.name} className="mb-3 last:mb-0 rounded-lg border border-border bg-background p-3">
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

/* ---------------- 弹窗主体 ---------------- */

export function NodeConfigDialog({
  node,
  projectId,
  templateCtx = null,
  onClose,
  onConfigChange,
  onDelete,
}: {
  node: EditorNode | null
  projectId: string
  templateCtx?: TemplateContext | null
  onClose: () => void
  onConfigChange: (nodeId: string, name: string, value: unknown) => void
  onDelete: (nodeId: string) => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  const def = node && getNodeType(node.data.nodeType)
  const fields = def?.configFields ?? []
  const config = node?.data.config ?? {}
  const visibleFields = fields.filter(
    (f) => !f.showWhen || config[f.showWhen.field] === f.showWhen.equals,
  )

  return (
    <AnimatePresence>
      {node && def && (
        <div className="absolute inset-0 z-30 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={onClose}
            className="absolute inset-0 bg-ink/40 backdrop-blur-sm"
          />
          <motion.div
            initial={{ scale: 0.96, opacity: 0, y: 8 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.96, opacity: 0, y: 8 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            className="relative z-10 flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl"
          >
            {/* header */}
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="font-heading text-base font-semibold tracking-tight text-ink">{def.label}</h3>
                  <span className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                    {node.data.nodeType}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{def.description}</p>
              </div>
              <button
                onClick={onClose}
                aria-label="关闭配置"
                className="shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* config fields */}
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              {fields.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">此节点无可配置参数</p>
              ) : (
                <div className="flex flex-col gap-4">
                  {visibleFields.map((field) => {
                    const value = node.data.config?.[field.name]
                    const missing =
                      field.required && (value === undefined || value === null || value === "")
                    return (
                      <label key={field.name} className="block">
                        <span className="mb-1.5 flex items-baseline justify-between">
                          <span className="text-[13px] font-medium text-ink">
                            {field.label}
                            {field.required && <span className="ml-0.5 text-destructive">*</span>}
                          </span>
                          {missing && <span className="text-[10px] text-destructive">必填</span>}
                        </span>
                        {field.kind === "contentRef" ? (
                          <ContentRefControl
                            projectId={projectId}
                            config={node.data.config ?? {}}
                            onSet={(name, v) => onConfigChange(node.id, name, v)}
                          />
                        ) : field.kind === "assetRef" ? (
                          <AssetRefControl
                            projectId={projectId}
                            assetKind={field.assetKind ?? "image"}
                            config={node.data.config ?? {}}
                            onSet={(name, v) => onConfigChange(node.id, name, v)}
                          />
                        ) : (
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
                                const options = dependent.optionsByValue?.[String(v)] ?? []
                                const current = node.data.config?.[dependent.name]
                                if (!options.some((o) => o.value === current)) {
                                  onConfigChange(node.id, dependent.name, options[0]?.value)
                                }
                              }
                            }}
                          />
                        )}
                      </label>
                    )
                  })}
                </div>
              )}

              {/* 固定形状节点的输出结构(只读) */}
              <OutputSchemaSection ports={def.outputs} />
            </div>

            {/* footer */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border bg-muted/30 px-5 py-3">
              {node.data.nodeType !== "inspiration_input" ? (
                <button
                  onClick={() => onDelete(node.id)}
                  className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  删除此节点
                </button>
              ) : (
                <span />
              )}
              <button
                onClick={onClose}
                className="rounded-md bg-ink px-4 py-1.5 text-sm font-medium text-paper shadow-sm transition-opacity hover:opacity-90"
              >
                完成
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
