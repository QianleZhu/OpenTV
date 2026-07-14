"use client"

// 节点「运行结果」侧栏(单击节点打开):纯观测 + 人工微调。
// v0 观感:右侧滑入、细边框、卡片式展示框;状态色走语义 token(进行中=蓝,完成=绿,失败=红)。
// 逻辑沿用原 node-config-drawer 的 StepResult/ActivityTimeline/PromoteButton/InputEditor,不改行为。

import { useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { X } from "lucide-react"
import { getNodeType, type NodeActivity } from "@/lib/workflow/node-catalog"
import { ImageZoom } from "./image-zoom"
import type { EditorNode } from "./workflow-node"
import type { StepState } from "./use-run-events"

const STEP_STATUS_LABEL: Record<string, { text: string; cls: string }> = {
  pending: { text: "等待执行", cls: "text-muted-foreground" },
  running: { text: "执行中…", cls: "text-vermilion" },
  succeeded: { text: "已完成", cls: "text-sage" },
  failed: { text: "失败", cls: "text-destructive" },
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

const isMedia = (value: unknown): value is { url: string } =>
  !!value && typeof value === "object" && typeof (value as { url?: unknown }).url === "string"

const inputCls =
  "w-full rounded-md border border-border bg-background px-3 text-sm text-ink outline-none transition-colors placeholder:text-muted-foreground/50 hover:border-foreground/25 focus:border-foreground/40"

/// 执行过程时间线:把 Agent 循环的每一步(调了哪个工具、入参→返回、本步文本)摊开,
/// 让「模型在做什么」实时可见,而不是黑盒等一个最终结果。
function ActivityTimeline({ activities }: { activities: NodeActivity[] }) {
  return (
    <div>
      <h4 className="mb-2 text-xs font-medium text-foreground/70">执行过程</h4>
      <ol className="flex flex-col gap-2">
        {activities.map((activity, i) => (
          <li key={i} className="rounded-lg border border-border bg-background p-2.5">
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

/// 人工保存到素材库(先审后存):点了才落库,管线不自动引用
function PromoteButton({ runId, nodeId, port }: { runId: string; nodeId: string; port: string }) {
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle")
  return (
    <button
      onClick={async () => {
        setState("saving")
        try {
          const r = await fetch(`/api/runs/${runId}/promote`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ nodeId, port }),
          })
          setState(r.ok ? "saved" : "error")
        } catch {
          setState("error")
        }
      }}
      disabled={state === "saving" || state === "saved"}
      className="mt-1.5 inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-[11px] text-foreground/70 transition-colors hover:border-foreground/30 hover:text-ink disabled:opacity-60"
    >
      {state === "saved" ? "已保存到素材库" : state === "saving" ? "保存中…" : state === "error" ? "保存失败,重试" : "保存到素材库"}
    </button>
  )
}

/// 人工微调的输入编辑:文本类输入可改(受控);结构化输入只读
function InputEditor({
  input,
  edited,
  setEdited,
}: {
  input: Record<string, unknown>
  edited: Record<string, string>
  setEdited: (next: Record<string, string>) => void
}) {
  const entries = Object.entries(input)
  if (entries.length === 0) return null
  return (
    <div>
      <h4 className="mb-2 text-xs font-medium text-foreground/70">输入(文本可微调)</h4>
      <div className="flex flex-col gap-2">
        {entries.map(([port, value]) =>
          typeof value === "string" ? (
            <div key={port}>
              <p className="mb-1 font-mono text-[10px] text-muted-foreground">{port}</p>
              <textarea
                value={edited[port] ?? ""}
                onChange={(e) => setEdited({ ...edited, [port]: e.target.value })}
                rows={3}
                className={`${inputCls} resize-y py-2 text-xs leading-relaxed`}
              />
            </div>
          ) : (
            <div key={port}>
              <p className="mb-1 font-mono text-[10px] text-muted-foreground">{port}(结构化,只读)</p>
              <pre className="max-h-32 overflow-auto rounded-md border border-border bg-background px-3 py-2 text-[11px] leading-relaxed text-foreground/70">
                {asText(value)}
              </pre>
            </div>
          ),
        )}
      </div>
    </div>
  )
}

/// 结果正文:随节点切换重挂载(aside 的 key=node.id),故用 useState 初始化 edited 即可。
function ResultBody({
  step,
  nodeId,
  runId,
  running,
  onFineTune,
}: {
  step: StepState
  nodeId: string
  runId: string | null
  running: boolean
  onFineTune?: (nodeId: string, inputs: Record<string, unknown>) => void
}) {
  const output =
    step.output && typeof step.output === "object"
      ? (step.output as Record<string, unknown>)
      : null
  const input =
    step.input && typeof step.input === "object"
      ? (step.input as Record<string, unknown>)
      : null
  const activities = step.activities ?? []

  const [edited, setEdited] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(input ?? {}).filter(([, v]) => typeof v === "string") as [string, string][],
    ),
  )
  const ran = Boolean(output || input || step.error)

  return (
    <div className="flex flex-col gap-6">
      {step.error && (
        <p className="rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive">
          {step.error}
        </p>
      )}

      {/* 人工在环:改输入 / 改节点配置(配置弹窗里)→ 重跑当前 + 全部下游 */}
      {input && onFineTune && <InputEditor input={input} edited={edited} setEdited={setEdited} />}

      {onFineTune && ran && (
        <div>
          <button
            onClick={() => onFineTune(nodeId, edited)}
            disabled={running}
            title="用当前节点配置 + 改后的输入,重跑此节点及其全部下游"
            className="inline-flex items-center gap-1.5 rounded-md bg-ink px-3 py-1.5 text-xs font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            微调并重跑(含下游)
          </button>
          <p className="mt-1 text-[10px] text-muted-foreground">
            会带上在配置弹窗里改过的节点配置(如图片比例、分辨率)
          </p>
        </div>
      )}

      {activities.length > 0 && <ActivityTimeline activities={activities} />}

      {output && (
        <div>
          <h4 className="mb-2 text-xs font-medium text-foreground/70">输出产物</h4>
          <div className="flex flex-col gap-3">
            {Object.entries(output).map(([port, value]) => (
              <div key={port}>
                <p className="mb-1.5 font-mono text-[10px] text-muted-foreground">{port}</p>
                {isImageLike(port, value) ? (
                  <ImageZoom
                    src={value.url}
                    alt={port}
                    className="max-h-48 w-full rounded-lg border border-border object-cover"
                  />
                ) : (
                  <pre className="max-h-48 overflow-auto rounded-lg border border-border bg-background px-3 py-2 text-[11px] leading-relaxed text-foreground/80">
                    {asText(value)}
                  </pre>
                )}
                {/* 媒体产物:人工审查后保存到素材库 */}
                {runId && isMedia(value) && <PromoteButton runId={runId} nodeId={nodeId} port={port} />}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export function NodeResultPanel({
  node,
  runId = null,
  running = false,
  step = null,
  onClose,
  onFineTune,
}: {
  node: EditorNode | null
  runId?: string | null
  running?: boolean
  step?: StepState | null
  onClose: () => void
  onFineTune?: (nodeId: string, inputs: Record<string, unknown>) => void
}) {
  const def = node && getNodeType(node.data.nodeType)
  const status = step ? STEP_STATUS_LABEL[step.status] ?? STEP_STATUS_LABEL.pending : null

  return (
    <AnimatePresence>
      {node && def && (
        <motion.aside
          key={node.id}
          initial={{ x: 40, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: 40, opacity: 0 }}
          transition={{ type: "spring", stiffness: 380, damping: 34 }}
          className="absolute inset-y-0 right-0 z-20 flex w-[360px] max-w-full flex-col border-l border-border bg-card shadow-xl"
        >
          {/* header */}
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-5 py-4">
            <div className="flex min-w-0 items-center gap-2">
              <h3 className="truncate font-heading text-base font-semibold tracking-tight text-ink">
                {def.label}
              </h3>
              <span className="shrink-0 rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                {node.data.nodeType}
              </span>
              {status && <span className={`shrink-0 text-xs font-medium ${status.cls}`}>{status.text}</span>}
            </div>
            <button
              onClick={onClose}
              aria-label="关闭结果面板"
              className="shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* body */}
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {step ? (
              <ResultBody
                step={step}
                nodeId={node.id}
                runId={runId}
                running={running}
                onFineTune={onFineTune}
              />
            ) : (
              <div className="flex h-40 items-center justify-center px-6 text-center text-sm text-muted-foreground">
                此节点尚未运行 · 运行工作流后在这里看结果
              </div>
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  )
}
