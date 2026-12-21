"use client"

// 属性区提供精确帧数和位置调整，表单控件沿用 Base UI。
import { Input } from "@base-ui/react/input"
import { Button } from "@/components/ui/button"
import { clipEnd, type EditClip, type EditDoc } from "@/lib/workflow/edit-schema"
import { findClip, linkedVoice, moveClips, originalAudio, reorderMainClip, trimClip, updateClip } from "@/lib/workflow/edit-commands"
import { clipLabel, timecode } from "./edit-timeline"

const field = "h-8 w-full appearance-none rounded-md border border-border bg-background px-2.5 text-xs focus-visible:outline-2 focus-visible:outline-ring"

// 输入完成后才提交，填写中间数字时不改动切点。
function NumberValue({ label, value, min, max, onChange }: { label: string; value: number; min?: number; max?: number; onChange: (value: number) => void }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-[11px] text-muted-foreground">
      {label}
      <Input key={value} type="number" min={min} max={max} defaultValue={value}
        className={`${field} font-mono [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none`}
        onBlur={(event) => {
          const raw = event.currentTarget.valueAsNumber
          if (!Number.isFinite(raw)) {
            event.currentTarget.value = String(value)
            return
          }
          const next = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, Math.round(raw)))
          event.currentTarget.value = String(value)
          if (next !== value) onChange(next)
        }}
        onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur() }} />
    </label>
  )
}

// 同时显示选区的时码，单选时允许修改字幕、源入点和画中画位置。
export function EditInspector({ doc, ids, onCommit, onSplit, onExtract, extracting }: {
  extracting?: boolean; onExtract?: (id: string, url: string) => void
  doc: EditDoc; ids: Set<string>; onCommit: (doc: EditDoc) => void; onSplit: () => void
}) {
  const selection = [...ids].flatMap((id) => findClip(doc, id) ?? [])
  const item = selection.length === 1 ? selection[0].clip : null
  const original = item && originalAudio(doc, item.id)
  const voice = item && linkedVoice(doc, item.id)
  const rect = item && "transform" in item && item.transform
    ? item.transform : { x: 0, y: 0, width: 1, height: 1 }
  const patch = (change: (clip: EditClip) => EditClip) => {
    if (item) onCommit(updateClip(doc, item.id, change))
  }

  return (
    <section className="space-y-4 p-3 text-xs">
      {selection.length === 0 ? <p className="text-muted-foreground">在时间轴选择片段</p> : (
        <div className="divide-y divide-border rounded-lg border border-border">
          {selection.map(({ clip, track }) => (
            <div key={clip.id} className="px-3 py-2">
              <p className="truncate font-medium text-ink">{track.name} · {clipLabel(clip)}</p>
              <p className="mt-1 font-mono text-[10px] text-muted-foreground">{timecode(clip.startFrame, doc.fps)} – {timecode(clipEnd(clip), doc.fps)}</p>
            </div>
          ))}
        </div>
      )}
      {item && <>
        <div className="grid grid-cols-2 gap-2">
          <NumberValue label="移动到帧" value={item.startFrame} min={0}
            onChange={(value) => onCommit(moveClips(doc, new Set([item.id]), value - item.startFrame))} />
          <NumberValue label="入点帧" value={item.startFrame} min={0} max={clipEnd(item) - 1}
            onChange={(value) => onCommit(trimClip(doc, item.id, "start", value))} />
          <NumberValue label="出点帧" value={clipEnd(item)} min={item.startFrame + 1}
            onChange={(value) => onCommit(trimClip(doc, item.id, "end", value))} />
        </div>
        {voice && <div className="space-y-1 text-xs">
          <p>人声与字幕已关联，移动、裁剪和分割同步。</p>
          <p className="text-muted-foreground">修改字幕仅更改显示文字。删除并合缝会同时删除两段。</p>
          <Button size="xs" variant="outline" onClick={() => onCommit(updateClip(doc, voice.id,
            (clip) => clip.kind === "audio" ? { ...clip, subtitleId: null } : clip))}>解除关联</Button>
        </div>}
        {item.kind === "subtitle" && (
          <label className="flex flex-col gap-1 text-muted-foreground">
            字幕文字
            <Input key={`${item.id}:${item.text}`} className={field} defaultValue={item.text}
              onBlur={(event) => {
                const text = event.currentTarget.value
                if (text !== item.text) patch((clip) => clip.kind === "subtitle" ? { ...clip, text } : clip)
              }}
              onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur() }} />
          </label>
        )}
        {selection.length === 1 && selection[0].track.id === doc.magneticTrackId && (
          <div className="flex items-center gap-2">
            <Button size="xs" variant="outline" onClick={() => onCommit(reorderMainClip(doc, item.id, -1))}>主轨前移</Button>
            <Button size="xs" variant="outline" onClick={() => onCommit(reorderMainClip(doc, item.id, 1))}>主轨后移</Button>
          </div>
        )}
        {original && <Button size="sm" variant="outline" onClick={() => onCommit(updateClip(doc, original.id,
          c => c.kind === "audio" ? { ...c, videoId: undefined } : c))}>解除原声关联</Button>}
        {onExtract && item.kind === "video" && !original && <Button size="sm" variant="outline" disabled={extracting}
          onClick={() => onExtract(item.id, item.asset.url)}>{extracting ? "提取中…" : "分离音频"}</Button>}
        {onExtract && item.kind === "video" && <Button size="sm" variant="outline"
          onClick={() => patch(c => c.kind === "video" ? { ...c, fit: c.fit === "contain" ? "cover" : "contain" } : c)}>
          {item.fit === "contain" ? "裁切铺满" : "完整显示"}</Button>}
        {"sourceInFrame" in item && <>
          <p className="font-mono text-[10px] text-muted-foreground">
            取用范围 {timecode(item.sourceInFrame, doc.fps)} – {timecode(item.sourceInFrame + item.durationInFrames, doc.fps)}
          </p>
          <div className="grid grid-cols-2 items-end gap-2">
            {!original && <NumberValue label="素材入点帧" value={item.sourceInFrame} min={0} max={item.sourceFrames - item.durationInFrames}
              onChange={(value) => patch((clip) => "sourceInFrame" in clip ? { ...clip, sourceInFrame: value } : clip)} />}
            <NumberValue label="音量 %" value={Math.round(item.volume * 100)} min={0} max={100}
              onChange={(value) => patch((clip) => "volume" in clip ? { ...clip, volume: value / 100 } : clip)} />
            <Button size="sm" variant="outline" disabled={Boolean(original && item.kind === "video")} aria-pressed={item.muted}
              onClick={() => patch((clip) => "muted" in clip ? { ...clip, muted: !clip.muted } : clip)}>
              {item.muted ? "取消静音" : "静音"}
            </Button>
          </div>
        </>}
        {(item.kind === "image" || item.kind === "video") && (
          <div className="grid grid-cols-2 gap-2 border-t border-border pt-3">
            {(["x", "y", "width", "height"] as const).map((key) => (
              <NumberValue key={key} label={`${{ x: "水平", y: "垂直", width: "宽度", height: "高度" }[key]} %`}
                value={Math.round(rect[key] * 100)} min={key === "x" || key === "y" ? 0 : 1} max={100}
                onChange={(value) => patch((clip) => clip.kind === "image" || clip.kind === "video"
                  ? { ...clip, transform: { ...rect, [key]: value / 100 } } : clip)} />
            ))}
          </div>
        )}
      </>}
      {selection.length > 0 && <Button size="sm" variant="outline" onClick={onSplit}>在播放头分割</Button>}
    </section>
  )
}
