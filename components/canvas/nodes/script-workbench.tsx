"use client"

// 脚本三段式工作台(全屏面板,对齐参考图3的布局):
//   ① 确认镜头(分镜表)  ② 准备资产(人物/场景/道具)  ③ 合成提示词
// 逐段确认推进(← 上一步 / → 下一步)。人物·场景·道具在画面描述里高亮。
// 数据来自 data(脚本节点提交后由 AI 生成:阶段1 的 shots + assets)。
// 待接:资产逐个生成图(阶段2)、最终提示词合成(阶段3)、批量生视频——现均为占位。

import { createPortal } from "react-dom"
import { ArrowRight, ChevronLeft, Check, MoreHorizontal, Plus, Sparkles, X } from "lucide-react"
import { cn } from "@/lib/utils"
import type { AssetKind, ScriptAsset, ScriptData, Shot } from "./script-node"

const STAGES = [
  { n: 1 as const, label: "确认镜头" },
  { n: 2 as const, label: "准备资产" },
  { n: 3 as const, label: "合成提示词" },
]

const KIND_LABEL: Record<AssetKind, string> = { character: "人物", scene: "场景", prop: "道具" }
const KIND_ORDER: AssetKind[] = ["character", "scene", "prop"]

/// 在画面描述里把命中的资产名高亮(单一强调色,按名长优先匹配避免子串抢占)
function Highlighted({ text, names }: { text: string; names: string[] }) {
  if (!text) return <span className="text-muted-foreground/40">—</span>
  if (names.length === 0) return <>{text}</>
  const esc = names
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  const re = new RegExp(`(${esc.join("|")})`, "g")
  return (
    <>
      {text.split(re).map((p, i) =>
        names.includes(p) ? (
          <span key={i} className="rounded bg-vermilion/10 px-1 font-medium text-vermilion">
            {p}
          </span>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  )
}

export function ScriptWorkbench({
  data,
  onClose,
  onChange,
}: {
  data: ScriptData
  onClose: () => void
  onChange: (patch: Partial<ScriptData>) => void
}) {
  const stage = data.stage ?? 1
  const shots = data.shots ?? []
  const assets = data.assets ?? []
  const assetNames = assets.map((a) => a.name)
  const generated = assets.filter((a) => a.imageUrl).length
  const composed = shots.filter((s) => s.prompt).length

  const subtitle = (n: 1 | 2 | 3) =>
    n === 1
      ? `${shots.length} 个镜头已就绪`
      : n === 2
        ? `${generated}/${assets.length} 已生成`
        : `${composed}/${shots.length} 已合成`

  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-background">
      {/* 顶栏:步骤条 + 进度 + 关闭 */}
      <header className="flex shrink-0 items-center gap-4 border-b border-border px-5 py-3">
        <nav className="mx-auto flex items-center">
          {STAGES.map((s, i) => {
            const active = s.n === stage
            const done = s.n < stage
            return (
              <div key={s.n} className="flex items-center">
                <button
                  onClick={() => onChange({ stage: s.n })}
                  className={cn(
                    "flex items-center gap-2.5 rounded-xl px-3 py-1.5 transition-colors",
                    active ? "bg-accent" : "hover:bg-accent/60",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                      active
                        ? "bg-ink text-paper"
                        : done
                          ? "bg-vermilion text-paper"
                          : "border border-border text-muted-foreground",
                    )}
                  >
                    {done ? <Check className="h-3.5 w-3.5" /> : s.n}
                  </span>
                  <span className="text-left">
                    <span className={cn("block text-sm font-medium", active ? "text-ink" : "text-muted-foreground")}>
                      {s.label}
                    </span>
                    <span className="block text-[11px] text-muted-foreground">{subtitle(s.n)}</span>
                  </span>
                </button>
                {i < STAGES.length - 1 && <span className="mx-2 h-px w-16 bg-border" />}
              </div>
            )
          })}
        </nav>
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground">{stage}/3 · 完成后可批量生视频</span>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
            title="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* 内容 */}
      <div className="min-h-0 flex-1 overflow-auto">
        {stage === 1 && <ShotTable shots={shots} names={assetNames} />}
        {stage === 2 && <AssetGrid assets={assets} />}
        {stage === 3 && <PromptList shots={shots} names={assetNames} />}
      </div>

      {/* 底栏 */}
      <footer className="flex shrink-0 items-center justify-between border-t border-border px-5 py-3">
        <div>
          {stage === 1 ? (
            <button
              disabled
              className="flex cursor-not-allowed items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-muted-foreground/60"
              title="即将开放"
            >
              <Plus className="h-4 w-4" />
              添加镜头
            </button>
          ) : (
            <button
              onClick={() => onChange({ stage: (stage - 1) as 1 | 2 })}
              className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
            >
              <ChevronLeft className="h-4 w-4" />
              上一步
            </button>
          )}
        </div>
        {stage < 3 ? (
          <button
            onClick={() => onChange({ stage: (stage + 1) as 2 | 3 })}
            className="flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper shadow-sm transition-opacity hover:opacity-90"
          >
            下一步:{stage === 1 ? "准备资产" : "合成提示词"}
            <ArrowRight className="h-4 w-4" />
          </button>
        ) : (
          <button
            disabled
            className="flex cursor-not-allowed items-center gap-2 rounded-full bg-ink/40 px-4 py-2 text-sm font-medium text-paper"
            title="即将开放"
          >
            <Sparkles className="h-4 w-4" />
            批量生视频
          </button>
        )}
      </footer>
    </div>,
    document.body,
  )
}

/* ── 阶段1:分镜表 ── */
function ShotTable({ shots, names }: { shots: Shot[]; names: string[] }) {
  const cols = ["镜号", "时长", "画面描述", "景别", "光影氛围", "对白·旁白", "音效", "运镜", "最终提示词", "操作"]
  return (
    <table className="w-full border-collapse text-sm">
      <thead className="sticky top-0 z-10 bg-background">
        <tr className="text-left text-xs text-muted-foreground">
          {cols.map((c) => (
            <th key={c} className="border-b border-border px-3 py-2.5 font-medium">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {shots.map((s) => (
          <tr key={s.id} className="align-top transition-colors hover:bg-accent/40">
            <td className="border-b border-border px-3 py-3 text-muted-foreground">{s.id}</td>
            <td className="border-b border-border px-3 py-3 text-muted-foreground">{s.duration ? `${s.duration}s` : "—"}</td>
            <td className="min-w-[280px] max-w-[340px] border-b border-border px-3 py-3 leading-relaxed text-ink">
              <Highlighted text={s.scene ?? ""} names={names} />
            </td>
            <td className="border-b border-border px-3 py-3 text-muted-foreground">{s.shotSize || "—"}</td>
            <td className="min-w-[140px] max-w-[180px] border-b border-border px-3 py-3 text-muted-foreground">{s.mood || "—"}</td>
            <td className="min-w-[140px] max-w-[180px] whitespace-pre-wrap border-b border-border px-3 py-3 text-muted-foreground">
              {s.dialogue ? <Highlighted text={s.dialogue} names={names} /> : <span className="text-muted-foreground/40">—</span>}
            </td>
            <td className="min-w-[140px] max-w-[180px] border-b border-border px-3 py-3 text-muted-foreground">{s.sfx || "—"}</td>
            <td className="min-w-[140px] max-w-[200px] border-b border-border px-3 py-3 text-muted-foreground">{s.camera || "—"}</td>
            <td className="border-b border-border px-3 py-3">
              {s.prompt ? (
                <button className="text-xs font-medium text-vermilion hover:underline">查看提示词</button>
              ) : (
                <span className="flex items-center gap-1 text-xs text-[oklch(0.7_0.15_60)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                  待更新
                </span>
              )}
            </td>
            <td className="border-b border-border px-3 py-3">
              <button className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-ink">
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/* ── 阶段2:资产(人物/场景/道具)—— 逐个生成图(占位) ── */
function AssetGrid({ assets }: { assets: ScriptAsset[] }) {
  return (
    <div className="mx-auto max-w-5xl space-y-8 px-6 py-6">
      {KIND_ORDER.map((kind) => {
        const list = assets.filter((a) => a.kind === kind)
        if (list.length === 0) return null
        return (
          <section key={kind}>
            <h3 className="mb-3 text-sm font-semibold tracking-tight text-ink">
              {KIND_LABEL[kind]}
              <span className="ml-2 text-xs font-normal text-muted-foreground">{list.length}</span>
            </h3>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {list.map((a) => (
                <div key={a.id} className="overflow-hidden rounded-xl border border-border bg-card shadow-sm transition-shadow hover:shadow-md">
                  <div className="relative flex aspect-square items-center justify-center bg-background">
                    {a.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.imageUrl} alt={a.name} className="h-full w-full object-cover" />
                    ) : (
                      <button
                        disabled
                        title="即将开放"
                        className="flex cursor-not-allowed flex-col items-center gap-1.5 text-muted-foreground/60"
                      >
                        <Sparkles className="h-5 w-5" />
                        <span className="text-xs">生成图片</span>
                      </button>
                    )}
                  </div>
                  <div className="p-3">
                    <p className="truncate text-sm font-medium text-ink">{a.name}</p>
                    {a.description && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{a.description}</p>}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

/* ── 阶段3:合成提示词 ── */
function PromptList({ shots, names }: { shots: Shot[]; names: string[] }) {
  return (
    <div className="mx-auto max-w-4xl space-y-3 px-6 py-6">
      {shots.map((s) => (
        <div key={s.id} className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent text-xs font-semibold text-ink">{s.id}</span>
            <span className="text-xs text-muted-foreground">{s.duration ? `${s.duration}s` : ""} · {s.shotSize || ""}</span>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-ink">
            <Highlighted text={s.scene ?? ""} names={names} />
          </p>
          <div className="mt-3 rounded-lg border border-border bg-background p-3">
            {s.prompt ? (
              <p className="font-mono text-xs leading-relaxed text-muted-foreground">{s.prompt}</p>
            ) : (
              <p className="flex items-center gap-1.5 text-xs text-[oklch(0.7_0.15_60)]">
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                待合成最终提示词
              </p>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}
