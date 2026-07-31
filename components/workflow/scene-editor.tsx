"use client"

// 段落编辑器 —— 「用户可以自己调整」的那一半。
//
// 关键:人改的是 **DSL(语义层)**,不是编译后的时间轴。所以人能表达的是「这段念这句话」
// 「这段大概 4 秒」,而不是「第 137 帧」。这是有意的:Agent 重新生成 DSL 时,人的修改
// 才有机会按 scene id 保留下来(见 spec 里「人工编辑落在哪一层」那个开放问题)。
import { ASPECT_SIZE, newSceneId, type Scene, type VideoDoc } from "@/lib/video-dsl/schema"
import { cn } from "@/lib/utils"
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react"

const KIND_LABEL: Record<Scene["kind"], string> = {
  cover: "封面",
  image: "配图",
  quote: "引述",
}

const ASPECT_LABEL: Record<VideoDoc["aspect"], string> = {
  "9:16": "竖屏 9:16",
  "16:9": "横屏 16:9",
  "1:1": "方形 1:1",
}

const STYLE_LABEL: Record<VideoDoc["style"], string> = {
  news: "资讯风(近黑底)",
  minimal: "极简风(米白底)",
}

export function SceneEditor({
  doc,
  selectedSceneId,
  onSelectScene,
  onChange,
}: {
  doc: VideoDoc
  selectedSceneId: string | null
  onSelectScene: (id: string | null) => void
  onChange: (next: VideoDoc) => void
}) {
  const selected = doc.scenes.find((s) => s.id === selectedSceneId) ?? null

  function patchDoc(patch: Partial<VideoDoc>) {
    onChange({ ...doc, ...patch })
  }

  function patchScene(id: string, patch: Partial<Scene>) {
    patchDoc({ scenes: doc.scenes.map((s) => (s.id === id ? { ...s, ...patch } : s)) })
  }

  function addScene() {
    const scene: Scene = {
      id: newSceneId(),
      kind: "image",
      title: "新的一段",
      body: "",
      durationSec: 4,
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
      {/* 整片设置 */}
      <div className="border-b border-border px-4 py-3">
        <input
          value={doc.title}
          onChange={(e) => patchDoc({ title: e.target.value })}
          placeholder="片名"
          className="w-full bg-transparent text-sm font-semibold tracking-tight text-ink outline-none placeholder:text-muted-foreground/60"
        />
        <div className="mt-3 flex flex-wrap gap-4">
          <Group label="画幅">
            {(Object.keys(ASPECT_SIZE) as VideoDoc["aspect"][]).map((a) => (
              <Chip key={a} active={doc.aspect === a} onClick={() => patchDoc({ aspect: a })}>
                {ASPECT_LABEL[a]}
              </Chip>
            ))}
          </Group>
          <Group label="风格包">
            {(Object.keys(STYLE_LABEL) as VideoDoc["style"][]).map((s) => (
              <Chip key={s} active={doc.style === s} onClick={() => patchDoc({ style: s })}>
                {STYLE_LABEL[s]}
              </Chip>
            ))}
          </Group>
        </div>
      </div>

      {/* 段落列表 */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex items-center justify-between px-4 py-2.5">
          <span className="text-xs font-medium text-ink">段落 · {doc.scenes.length}</span>
          <button
            onClick={addScene}
            className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-foreground/20 hover:text-ink"
          >
            <Plus className="h-3 w-3" />
            加一段
          </button>
        </div>

        {doc.scenes.length === 0 ? (
          <p className="px-4 pb-4 text-xs leading-relaxed text-muted-foreground">
            还没有段落。点「加一段」自己写,或者在左边直接告诉 Agent 你想做什么内容。
          </p>
        ) : (
          <ul className="space-y-1 px-2 pb-3">
            {doc.scenes.map((scene, i) => {
              const active = scene.id === selectedSceneId
              return (
                <li key={scene.id}>
                  <div
                    className={cn(
                      "rounded-lg border transition-colors",
                      active
                        ? "border-vermilion/50 bg-vermilion/[0.04]"
                        : "border-border bg-card hover:border-foreground/20",
                    )}
                  >
                    <div className="flex items-center gap-1.5 px-2.5 py-2">
                      <button
                        onClick={() => onSelectScene(active ? null : scene.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <span className="mr-1.5 font-mono text-[10px] text-muted-foreground">
                          {String(i + 1).padStart(2, "0")}
                        </span>
                        <span className="text-xs text-ink">{scene.title || "(无标题)"}</span>
                        <span className="ml-1.5 text-[10px] text-muted-foreground">
                          {KIND_LABEL[scene.kind]} · {scene.durationSec}s
                        </span>
                      </button>
                      <IconBtn label="上移" onClick={() => moveScene(scene.id, -1)} disabled={i === 0}>
                        <ArrowUp className="h-3 w-3" />
                      </IconBtn>
                      <IconBtn
                        label="下移"
                        onClick={() => moveScene(scene.id, 1)}
                        disabled={i === doc.scenes.length - 1}
                      >
                        <ArrowDown className="h-3 w-3" />
                      </IconBtn>
                      <IconBtn label="删除" onClick={() => removeScene(scene.id)} danger>
                        <Trash2 className="h-3 w-3" />
                      </IconBtn>
                    </div>

                    {/* 展开的表单:只有选中那一段显示,避免长列表变成一片输入框 */}
                    {active && selected && (
                      <div className="space-y-2.5 border-t border-border/70 px-2.5 py-2.5">
                        <Row label="形态">
                          {(Object.keys(KIND_LABEL) as Scene["kind"][]).map((k) => (
                            <Chip
                              key={k}
                              active={selected.kind === k}
                              onClick={() => patchScene(scene.id, { kind: k })}
                            >
                              {KIND_LABEL[k]}
                            </Chip>
                          ))}
                        </Row>
                        <Text
                          label="标题"
                          value={selected.title}
                          onChange={(v) => patchScene(scene.id, { title: v })}
                        />
                        <Text
                          label="正文"
                          value={selected.body}
                          multiline
                          onChange={(v) => patchScene(scene.id, { body: v })}
                        />
                        <Text
                          label="配图地址"
                          value={selected.imageUrl ?? ""}
                          placeholder="/project-covers/ai-grad.png 或 https://…"
                          onChange={(v) => patchScene(scene.id, { imageUrl: v || undefined })}
                        />
                        <Text
                          label="配音文案"
                          value={selected.narration ?? ""}
                          multiline
                          placeholder="填了之后,这段的时长将由配音音频的实际长度决定(TTS 接上后生效)"
                          onChange={(v) => patchScene(scene.id, { narration: v || undefined })}
                        />
                        <Row label={`时长 ${selected.durationSec}s`}>
                          <input
                            type="range"
                            min={0.5}
                            max={15}
                            step={0.5}
                            value={selected.durationSec}
                            onChange={(e) =>
                              patchScene(scene.id, { durationSec: Number(e.target.value) })
                            }
                            className="w-full accent-[var(--vermilion)]"
                          />
                        </Row>
                        <Row label="转场">
                          {(["fade", "cut"] as const).map((t) => (
                            <Chip
                              key={t}
                              active={selected.transition === t}
                              onClick={() => patchScene(scene.id, { transition: t })}
                            >
                              {t === "fade" ? "淡入" : "硬切"}
                            </Chip>
                          ))}
                        </Row>
                      </div>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      <div className="flex gap-1">{children}</div>
    </div>
  )
}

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
        <textarea
          rows={2}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className={cn(cls, "resize-y")}
        />
      ) : (
        <input
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className={cls}
        />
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
