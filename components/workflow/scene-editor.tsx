"use client"

// 幕编辑器 —— 「用户可以自己调整」的那一半。
//
// 关键:人改的是 **DSL(语义层)**,不是编译后的时间轴。所以人能表达的是「这句念什么」
// 「这幕画什么」,而不是「第 137 帧」。这是有意的:Agent 重新生成时,人的修改才有机会
// 按 id 保留下来(见 spec 里「人工编辑落在哪一层」那个开放问题)。
import {
  ASPECT_SIZE,
  newLineId,
  newSceneId,
  type Scene,
  type ShowSettings,
  type VideoDoc,
} from "@/lib/video-dsl/schema"
import { STYLE_PACK_SPECS } from "@/lib/video-dsl/style-packs"
import { estimateLineSeconds } from "@/lib/video-dsl/compile"
import { cn } from "@/lib/utils"
import { ArrowDown, ArrowUp, ImageIcon, Plus, Trash2, Volume2 } from "lucide-react"

const ASPECT_LABEL: Record<ShowSettings["aspect"], string> = {
  "16:9": "横屏 16:9",
  "9:16": "竖屏 9:16",
  "1:1": "方形 1:1",
}

export function SceneEditor({
  doc,
  show,
  selectedSceneId,
  onSelectScene,
  onChange,
  onShowChange,
}: {
  doc: VideoDoc
  /// 节目设定:画幅 / 风格包 / 角色库。**改这些影响整档节目所有集**,
  /// 所以走单独的保存通道(onShowChange),不混进这一集的文档。
  show: ShowSettings
  selectedSceneId: string | null
  onSelectScene: (id: string | null) => void
  onChange: (next: VideoDoc) => void
  onShowChange: (patch: Partial<ShowSettings>) => void
}) {
  const patchDoc = (patch: Partial<VideoDoc>) => onChange({ ...doc, ...patch })

  const patchScene = (id: string, patch: Partial<Scene>) =>
    patchDoc({ scenes: doc.scenes.map((s) => (s.id === id ? { ...s, ...patch } : s)) })

  function addScene() {
    const scene: Scene = {
      id: newSceneId(),
      kind: "story",
      headline: "",
      imagePrompt: "",
      characterIds: [],
      lines: [{ id: newLineId(), text: "" }],
      durationSec: 3,
      transition: "fade",
    }
    patchDoc({ scenes: [...doc.scenes, scene] })
    onSelectScene(scene.id)
  }

  function removeScene(id: string) {
    const rest = doc.scenes.filter((s) => s.id !== id)
    patchDoc({ scenes: rest })
    if (selectedSceneId === id) onSelectScene(rest[rest.length - 1]?.id ?? null)
  }

  function moveScene(id: string, delta: -1 | 1) {
    const i = doc.scenes.findIndex((s) => s.id === id)
    const j = i + delta
    if (i < 0 || j < 0 || j >= doc.scenes.length) return
    const next = [...doc.scenes]
    ;[next[i], next[j]] = [next[j], next[i]]
    patchDoc({ scenes: next })
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* 这一集的标题 */}
      <div className="shrink-0 border-b border-border px-4 py-3">
        <input
          value={doc.title}
          onChange={(e) => patchDoc({ title: e.target.value })}
          placeholder="这一集叫什么"
          className="w-full bg-transparent text-sm font-semibold tracking-tight text-ink outline-none placeholder:text-muted-foreground/60"
        />
      </div>

      {/* 节目设定:整档节目共享。改这里会影响所有集,所以单独一块、标注清楚。 */}
      <div className="shrink-0 border-b border-border px-4 py-3">
        <div className="mb-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
          节目设定 · 影响所有集
        </div>
        <div className="space-y-2.5">
          <Row label="画幅">
            {(Object.keys(ASPECT_SIZE) as ShowSettings["aspect"][]).map((a) => (
              <Chip key={a} active={show.aspect === a} onClick={() => onShowChange({ aspect: a })}>
                {ASPECT_LABEL[a]}
              </Chip>
            ))}
          </Row>
          <Row label="风格包">
            {(Object.keys(STYLE_PACK_SPECS) as ShowSettings["style"][]).map((k) => (
              <Chip key={k} active={show.style === k} onClick={() => onShowChange({ style: k })}>
                {STYLE_PACK_SPECS[k].label}
              </Chip>
            ))}
          </Row>
        </div>
      </div>

      {/* 角色库(节目级):同一个角色跨集复用同一张定妆图 —— 每集重生成既费钱又会长得不一样 */}
      {show.characters.length > 0 && (
        <div className="shrink-0 border-b border-border px-4 py-3">
          <div className="mb-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            角色库 · 定妆图(跨集复用)
          </div>
          <div className="flex flex-wrap gap-2">
            {show.characters.map((c) => (
              <div key={c.id} className="flex items-center gap-1.5" title={c.appearance}>
                {c.sheetUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- 供应商/OSS 任意域名,不走 next/image
                  <img
                    src={c.sheetUrl}
                    alt={c.name}
                    className="h-9 w-9 rounded-md border border-border object-cover"
                  />
                ) : (
                  <div className="flex h-9 w-9 items-center justify-center rounded-md border border-dashed border-border text-muted-foreground">
                    <ImageIcon className="h-3.5 w-3.5" />
                  </div>
                )}
                <span className="text-[11px] text-ink">{c.name}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 幕列表 */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex items-center justify-between px-4 py-2.5">
          <span className="text-xs font-medium text-ink">
            幕 · {doc.scenes.length}
            <span className="ml-1.5 text-muted-foreground">
              {doc.scenes.reduce((n, s) => n + s.lines.length, 0)} 句
            </span>
          </span>
          <button
            onClick={addScene}
            className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-foreground/20 hover:text-ink"
          >
            <Plus className="h-3 w-3" />
            加一幕
          </button>
        </div>

        {doc.scenes.length === 0 ? (
          <p className="px-4 pb-4 text-xs leading-relaxed text-muted-foreground">
            还没有内容。在左边填个主题点「开始生成」,或者点「加一幕」自己写。
          </p>
        ) : (
          <ul className="space-y-1 px-2 pb-3">
            {doc.scenes.map((scene, i) => (
              <SceneRow
                key={scene.id}
                scene={scene}
                index={i}
                total={doc.scenes.length}
                active={scene.id === selectedSceneId}
                onToggle={() => onSelectScene(scene.id === selectedSceneId ? null : scene.id)}
                onPatch={(patch) => patchScene(scene.id, patch)}
                onRemove={() => removeScene(scene.id)}
                onMove={(d) => moveScene(scene.id, d)}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function SceneRow({
  scene,
  index,
  total,
  active,
  onToggle,
  onPatch,
  onRemove,
  onMove,
}: {
  scene: Scene
  index: number
  total: number
  active: boolean
  onToggle: () => void
  onPatch: (patch: Partial<Scene>) => void
  onRemove: () => void
  onMove: (delta: -1 | 1) => void
}) {
  const isHook = scene.kind === "hook"
  const label = isHook ? scene.headline || "开场大字" : scene.lines[0]?.text || "(空)"

  const patchLine = (id: string, text: string) =>
    onPatch({ lines: scene.lines.map((l) => (l.id === id ? { ...l, text } : l)) })

  const addLine = () =>
    onPatch({ lines: [...scene.lines, { id: newLineId(), text: "" }] })

  const removeLine = (id: string) =>
    onPatch({ lines: scene.lines.filter((l) => l.id !== id) })

  return (
    <li>
      <div
        className={cn(
          "rounded-lg border transition-colors",
          active ? "border-vermilion/50 bg-vermilion/[0.04]" : "border-border bg-card hover:border-foreground/20",
        )}
      >
        <div className="flex items-center gap-1.5 px-2.5 py-2">
          <button onClick={onToggle} className="min-w-0 flex-1 text-left">
            <span className="mr-1.5 font-mono text-[10px] text-muted-foreground">
              {String(index + 1).padStart(2, "0")}
            </span>
            {isHook && (
              <span className="mr-1.5 rounded bg-accent px-1 py-px text-[9px] text-muted-foreground">
                钩子
              </span>
            )}
            <span className="text-xs text-ink">{label}</span>
            {!isHook && (
              <span className="ml-1.5 text-[10px] text-muted-foreground">{scene.lines.length} 句</span>
            )}
          </button>
          {scene.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- 供应商/OSS 任意域名,不走 next/image
            <img src={scene.imageUrl} alt="" className="h-6 w-9 rounded object-cover" />
          )}
          <IconBtn label="上移" onClick={() => onMove(-1)} disabled={index === 0}>
            <ArrowUp className="h-3 w-3" />
          </IconBtn>
          <IconBtn label="下移" onClick={() => onMove(1)} disabled={index === total - 1}>
            <ArrowDown className="h-3 w-3" />
          </IconBtn>
          <IconBtn label="删除这一幕" onClick={onRemove} danger>
            <Trash2 className="h-3 w-3" />
          </IconBtn>
        </div>

        {active && (
          <div className="space-y-2.5 border-t border-border/70 px-2.5 py-2.5">
            <Row label="形态">
              {(["hook", "story"] as const).map((k) => (
                <Chip key={k} active={scene.kind === k} onClick={() => onPatch({ kind: k })}>
                  {k === "hook" ? "开场钩子" : "正片"}
                </Chip>
              ))}
            </Row>

            {isHook ? (
              <>
                <Text label="大字文案" value={scene.headline} onChange={(v) => onPatch({ headline: v })} />
                <Row label={`停留 ${scene.durationSec}s`}>
                  <input
                    type="range"
                    min={1}
                    max={8}
                    step={0.5}
                    value={scene.durationSec}
                    onChange={(e) => onPatch({ durationSec: Number(e.target.value) })}
                    className="w-full accent-[var(--vermilion)]"
                  />
                </Row>
              </>
            ) : (
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-[10px] font-medium text-muted-foreground">
                    旁白 / 字幕(一句一条)
                  </span>
                  <button
                    onClick={addLine}
                    className="text-[10px] text-muted-foreground transition-colors hover:text-ink"
                  >
                    + 加一句
                  </button>
                </div>
                <ul className="space-y-1">
                  {scene.lines.map((l) => (
                    <li key={l.id} className="flex items-start gap-1">
                      <textarea
                        rows={1}
                        value={l.text}
                        onChange={(e) => patchLine(l.id, e.target.value)}
                        placeholder="这句念什么"
                        className="min-h-7 flex-1 resize-y rounded-md border border-border bg-paper px-2 py-1 text-xs leading-relaxed text-ink outline-none transition-colors focus:border-vermilion placeholder:text-muted-foreground/60"
                      />
                      <span
                        className="mt-1.5 w-9 shrink-0 text-right font-mono text-[10px] text-muted-foreground"
                        title={l.durationSec ? "配音实测时长" : "按字数估算(还没配音)"}
                      >
                        {l.durationSec ? (
                          <span className="text-sage">{l.durationSec.toFixed(1)}s</span>
                        ) : (
                          `~${estimateLineSeconds(l.text).toFixed(1)}s`
                        )}
                      </span>
                      <IconBtn label="删除这句" onClick={() => removeLine(l.id)} danger>
                        <Trash2 className="h-3 w-3" />
                      </IconBtn>
                    </li>
                  ))}
                </ul>
                {scene.lines.some((l) => l.audioUrl) && (
                  <p className="mt-1 flex items-center gap-1 text-[10px] text-sage">
                    <Volume2 className="h-3 w-3" />
                    已配音,时长以音频为准
                  </p>
                )}
              </div>
            )}

            <Text
              label="配图地址"
              value={scene.imageUrl ?? ""}
              placeholder="留空则由「开始生成」自动出图"
              onChange={(v) => onPatch({ imageUrl: v || undefined })}
            />
            <Text
              label="画面描述(英文,重新出图时用)"
              value={scene.imagePrompt}
              multiline
              onChange={(v) => onPatch({ imagePrompt: v })}
            />
            <Row label="转场">
              {(["fade", "cut"] as const).map((t) => (
                <Chip key={t} active={scene.transition === t} onClick={() => onPatch({ transition: t })}>
                  {t === "fade" ? "淡入" : "硬切"}
                </Chip>
              ))}
            </Row>
          </div>
        )}
      </div>
    </li>
  )
}

/* ── 小组件 ── */

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 text-[10px] font-medium text-muted-foreground">{label}</div>
      <div className="flex flex-wrap gap-1">{children}</div>
    </div>
  )
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "rounded-md border px-2 py-1 text-[11px] font-medium transition-colors",
        active
          ? "border-vermilion bg-vermilion/10 text-vermilion"
          : "border-border text-muted-foreground hover:border-foreground/20 hover:text-ink",
      )}
    >
      {children}
    </button>
  )
}

function Text({
  label,
  value,
  onChange,
  placeholder,
  multiline,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  multiline?: boolean
}) {
  const cls =
    "w-full rounded-md border border-border bg-paper px-2 py-1.5 text-xs leading-relaxed text-ink outline-none transition-colors focus:border-vermilion placeholder:text-muted-foreground/60"
  return (
    <div>
      <div className="mb-1 text-[10px] font-medium text-muted-foreground">{label}</div>
      {multiline ? (
        <textarea rows={2} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={cn(cls, "resize-y")} />
      ) : (
        <input value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={cls} />
      )}
    </div>
  )
}

function IconBtn({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  danger?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors disabled:opacity-30",
        danger
          ? "text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          : "text-muted-foreground hover:bg-accent hover:text-ink",
      )}
    >
      {children}
    </button>
  )
}
