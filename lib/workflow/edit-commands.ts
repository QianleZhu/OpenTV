// 逐帧剪辑命令。拖动预览和松手提交使用同一套位置约束。
import { uid } from "@/lib/uid"
import { clipEnd, editDocSchema, editDuration, type EditClip, type EditDoc, type EditTrack } from "./edit-schema"

// 所有帧数入口取整，编辑区间始终为整数帧。
function clampFrame(frame: number, min: number, max: number) {
  return Math.min(max, Math.max(min, Math.round(frame)))
}

// 轨道联合类型保留片段类别，调用前已按目标轨检查。
function setClips(track: EditTrack, clips: EditClip[]): EditTrack {
  return { ...track, clips } as EditTrack
}

// 给定片段 ID 查找其位置。
export function findClip(doc: EditDoc, id: string) {
  for (const track of doc.tracks) {
    const clip = track.clips.find((clip) => clip.id === id)
    if (clip) return { track, clip }
  }
}

// 只联动具有明确绑定的人声，普通字幕和背景音乐独立编辑。
export function linkedVoice(doc: EditDoc, id: string) {
  const voices = doc.tracks.find((row) => row.kind === "voice")
  if (voices?.kind !== "voice") return
  return voices.clips.find((voice) => voice.subtitleId && (voice.subtitleId === id || voice.id === id))
}

// 分离原声后通过片段编号联动，其他配乐与人声保持独立。
export function originalAudio(doc: EditDoc, id: string) {
  for (const track of doc.tracks) {
    if (track.kind !== "voice") continue
    const audio = track.clips.find(c => c.videoId && (c.videoId === id || c.id === id))
    if (audio) return audio
  }
}

// 提取成功后一次提交静音和音轨，撤销时同时恢复。
export function separateAudio(doc: EditDoc, id: string, url: string): EditDoc {
  const clip = findClip(doc, id)?.clip
  if (clip?.kind !== "video" || originalAudio(doc, id)) return doc
  const next = updateClip(doc, id, current => ({ ...current, muted: true }))
  return { ...next, tracks: [...next.tracks, {
    kind: "voice", name: "原声", id: uid(), clips: [{
      id: uid(), kind: "audio", videoId: id, asset: { url, name: clip.asset.name + " 原声" },
      sourceInFrame: clip.sourceInFrame, sourceFrames: clip.sourceFrames, startFrame: clip.startFrame,
      durationInFrames: clip.durationInFrames, volume: clip.volume, muted: clip.muted,
    }],
  }] }
}

// 多选中同时包含人声和字幕时，只移动一次。
function includePairs(doc: EditDoc, ids: ReadonlySet<string>) {
  const result = new Set(ids)
  for (const id of ids) {
    const audio = originalAudio(doc, id)
    if (audio?.videoId) {
      result.add(audio.videoId)
      result.add(audio.id)
    }
    const voice = linkedVoice(doc, id)
    if (voice?.subtitleId) {
      result.add(voice.id)
      result.add(voice.subtitleId)
    }
  }
  return result
}

// 计算所选片段的合法位移，抵达最近邻后停止。
export function moveClips(doc: EditDoc, ids: ReadonlySet<string>, delta: number, targetTrackId?: string): EditDoc {
  ids = includePairs(doc, ids)
  const entries = [...ids].flatMap((id) => findClip(doc, id) ?? [])
  if (!entries.length) return doc
  const [{ track, clip }] = entries
  if (entries.length === 1 && targetTrackId && targetTrackId !== track.id) {
    const target = doc.tracks.find((row) => row.id === targetTrackId)
    const startFrame = clampFrame(clip.startFrame + delta, 0, Infinity)
    const moved = { ...clip, startFrame }
    if (track.kind !== "visual" || target?.kind !== "visual" || !fits(target, moved)) return doc
    return {
      ...doc,
      tracks: doc.tracks.map((row) => {
        if (row === track) return setClips(row, row.clips.filter((c) => c !== clip))
        if (row === target) return setClips(row, [...row.clips, moved])
        return row
      }),
    }
  }

  let min = -Infinity
  let max = Infinity
  for (const entry of entries) {
    const { clip, track } = entry
    min = Math.max(min, -clip.startFrame)
    for (const neighbor of track.clips) {
      if (ids.has(neighbor.id)) continue
      if (clipEnd(neighbor) <= clip.startFrame) min = Math.max(min, clipEnd(neighbor) - clip.startFrame)
      if (neighbor.startFrame >= clipEnd(clip)) max = Math.min(max, neighbor.startFrame - clipEnd(clip))
    }
  }
  const offset = clampFrame(delta, min, max)
  return offset ? mapClips(doc, (clip) => ids.has(clip.id) ? { ...clip, startFrame: clip.startFrame + offset } : clip) : doc
}

// 源入点与幕内动效都随左裁或分割前进。
function shiftSource(clip: EditClip, offset: number): EditClip {
  if ("sourceInFrame" in clip) return { ...clip, sourceInFrame: clip.sourceInFrame + offset }
  if (clip.kind === "image" && clip.scene) {
    return { ...clip, scene: { ...clip.scene, offset: Math.max(0, clip.scene.offset + offset) } }
  }
  return clip
}

// 调整单侧边界，保留至少一帧并受相邻片段和源素材约束。
export function trimClip(doc: EditDoc, id: string, side: "start" | "end", frame: number): EditDoc {
  const voice = linkedVoice(doc, id)
  if (voice?.subtitleId) {
    // 先按音源范围裁剪，再将字幕对齐到实际可用帧，遇到相邻字幕时拒绝覆盖。
    const next = trimSingle(doc, voice.id, side, frame)
    if (next === doc) return doc
    const audio = findClip(next, voice.id)!.clip
    const synced = updateClip(next, voice.subtitleId, (line) => ({
      ...line, startFrame: audio.startFrame, durationInFrames: audio.durationInFrames,
    }))
    return editDocSchema.safeParse(synced).success ? synced : doc
  }
  const pair = originalAudio(doc, id)
  const target = pair?.videoId ?? id
  const entry = findClip(doc, target)
  const next = trimSingle(doc, target, side, frame)
  if (!entry || next === doc) return next
  const trimmed = findClip(next, target)!.clip
  const shift = trimmed.durationInFrames - entry.clip.durationInFrames
  const ripple = entry.track.id === doc.magneticTrackId
  // 主轨缩短时仅移动后续镜头及关联原声，保留配乐和字幕的绝对时间。
  const adjusted = mapClips(next, c => {
    if (c.id === target && ripple) return { ...c, startFrame: entry.clip.startFrame }
    if (ripple && c.startFrame > entry.clip.startFrame && entry.track.clips.some(item => item.id === c.id)) {
      return { ...c, startFrame: c.startFrame + shift }
    }
    return c
  })
  return syncOriginals(adjusted)
}

// 原声与画面共用素材入点和时间区间，解除关联后独立编辑。
function syncOriginals(doc: EditDoc) {
  return mapClips(doc, c => {
    if (c.kind !== "audio" || !c.videoId) return c
    const video = findClip(doc, c.videoId)?.clip
    return video?.kind === "video" ? { ...c, startFrame: video.startFrame,
      sourceInFrame: video.sourceInFrame, durationInFrames: video.durationInFrames } : c
  })
}

// 单片段裁剪受同轨邻居与素材长度约束。
function trimSingle(doc: EditDoc, id: string, side: "start" | "end", frame: number) {
  const entry = findClip(doc, id)
  if (!entry) return doc
  const { clip, track } = entry
  const end = clipEnd(clip)
  let earliest = 0
  let latest = Infinity
  for (const neighbor of track.clips) {
    if (clipEnd(neighbor) <= clip.startFrame) earliest = Math.max(earliest, clipEnd(neighbor))
    if (neighbor.startFrame >= end) latest = Math.min(latest, neighbor.startFrame)
  }
  if ("sourceInFrame" in clip) {
    earliest = Math.max(earliest, clip.startFrame - clip.sourceInFrame)
    latest = Math.min(latest, clip.startFrame + clip.sourceFrames - clip.sourceInFrame)
  }
  if (side === "start") {
    const startFrame = clampFrame(frame, earliest, end - 1)
    if (startFrame === clip.startFrame) return doc
    return mapClips(doc, (c) => c === clip
      ? { ...shiftSource(c, startFrame - c.startFrame), startFrame, durationInFrames: end - startFrame }
      : c)
  }
  const durationInFrames = clampFrame(frame, clip.startFrame + 1, latest) - clip.startFrame
  return durationInFrames === clip.durationInFrames
    ? doc
    : mapClips(doc, (c) => c === clip ? { ...c, durationInFrames } : c)
}

// 只切经过播放头的选中片段，右段从原源入点和动效进度继续。
export function splitClips(doc: EditDoc, ids: ReadonlySet<string>, frame: number): EditDoc {
  ids = includePairs(doc, ids)
  // 右半段使用一对新的片段 ID，避免重配右句时覆盖左句。
  const rightIds = new Map([...ids].map((id) => [id, uid()]))
  let changed = false
  const tracks = doc.tracks.map((track) => {
    const clips = (track.clips as EditClip[]).flatMap((clip) => {
      if (!ids.has(clip.id) || frame <= clip.startFrame || frame >= clipEnd(clip)) return [clip]
      changed = true
      const leftLength = frame - clip.startFrame
      return [
        { ...clip, durationInFrames: leftLength },
        {
          ...shiftSource(clip, leftLength),
          id: rightIds.get(clip.id)!,
          ...(clip.kind === "audio" && clip.videoId ? { videoId: rightIds.get(clip.videoId) } : {}),
          ...(clip.kind === "audio" && clip.subtitleId ? { subtitleId: rightIds.get(clip.subtitleId) } : {}),
          startFrame: frame,
          durationInFrames: clip.durationInFrames - leftLength,
        },
      ]
    })
    return setClips(track, clips)
  })
  return changed ? { ...doc, tracks } : doc
}

// 删除后只合拢原所在轨上的空位。
export function deleteClips(doc: EditDoc, ids: ReadonlySet<string>, closeGap = false): EditDoc {
  // 关联原声随画面一并删除，解除关联后可以单独删除。
  const removing = new Set(ids)
  for (const id of ids) {
    const audio = originalAudio(doc, id)
    if (audio?.videoId) {
      removing.add(audio.videoId)
      removing.add(audio.id)
    }
  }
  ids = closeGap ? includePairs(doc, removing) : removing
  if (![...ids].some((id) => findClip(doc, id))) return doc
  // 两条轨道的独立素材可能不等长，合缝后仍以人声为准。
  const next = {
    ...doc,
    tracks: doc.tracks.map((track) => {
      let shift = 0
      const ordered = [...track.clips].sort((a, b) => a.startFrame - b.startFrame)
      const clips = ordered.flatMap((clip) => {
        if (ids.has(clip.id)) {
          if (closeGap) shift += clip.durationInFrames
          return []
        }
        if (clip.kind === "audio" && clip.subtitleId && ids.has(clip.subtitleId)) {
          return [{ ...clip, subtitleId: undefined, startFrame: clip.startFrame - shift }]
        }
        return [shift ? { ...clip, startFrame: clip.startFrame - shift } : clip]
      })
      return setClips(track, clips)
    }),
  }
  if (!closeGap) return next
  const synced = mapClips(syncOriginals(next), (clip) => {
    const voice = clip.kind === "subtitle" && linkedVoice(next, clip.id)
    return voice ? { ...clip, startFrame: voice.startFrame } : clip
  })
  return editDocSchema.safeParse(synced).success ? synced : doc
}

// 追加的画面轨显示在主画面上方，合成时也在更高的层级。
export function addVisualTrack(doc: EditDoc): EditDoc {
  const count = doc.tracks.filter((track) => track.kind === "visual").length
  return {
    ...doc,
    tracks: [{ id: uid(), kind: "visual", name: `叠加画面 ${count}`, clips: [] }, ...doc.tracks],
  }
}

// 新片段从播放头起寻找可放入的第一块空间，已有片段保留位置。
export function insertClip(doc: EditDoc, trackId: string, incoming: EditClip): EditDoc {
  const track = doc.tracks.find((row) => row.id === trackId)
  if (!track || !matches(track, incoming)) return doc
  let startFrame = incoming.startFrame
  for (const clip of [...track.clips].sort((a, b) => a.startFrame - b.startFrame)) {
    if (clipEnd(clip) > startFrame && clip.startFrame < startFrame + incoming.durationInFrames) {
      startFrame = clipEnd(clip)
    }
  }
  return { ...doc, tracks: doc.tracks.map((row) => row === track ? setClips(row, [...row.clips, { ...incoming, startFrame }]) : row) }
}

// 主轨重排：交换主画面轨上相邻片段并同步关联原声，其他轨道保持不变。
export function reorderMainClip(doc: EditDoc, id: string, direction: -1 | 1): EditDoc {
  const track = doc.tracks.find(row => row.id === doc.magneticTrackId && row.kind === "visual")
  if (!track || track.kind !== "visual") return doc
  const ordered = [...track.clips].sort((a, b) => a.startFrame - b.startFrame)
  const index = ordered.findIndex(c => c.id === id)
  const target = index + direction
  if (index < 0 || target < 0 || target >= ordered.length) return doc
  const nextOrder = ordered.slice()
  const [moved] = nextOrder.splice(index, 1)
  nextOrder.splice(target, 0, moved)
  let cursor = 0
  const repacked = nextOrder.map(clip => {
    const updated = { ...clip, startFrame: cursor }
    cursor += clip.durationInFrames
    return updated
  })
  const nextDoc: EditDoc = {
    ...doc,
    tracks: doc.tracks.map(row => row === track ? setClips(row, repacked) : row),
  }
  return syncOriginals(nextDoc)
}

// 用新版本视频替换片段：保留位置、音量、裁剪与适配；新素材过短时先压缩取用范围并合拢主轨；支持保留或同步替换已分离原声。
export function replaceVideoSource(
  doc: EditDoc,
  id: string,
  nextUrl: string,
  nextFrames: number,
  nextName?: string,
  audioMode: "keep" | "replace" = "keep",
  nextAudioUrl?: string,
): EditDoc {
  const entry = findClip(doc, id)
  if (!entry || entry.clip.kind !== "video" || nextFrames < 1) return doc
  const clip = entry.clip
  const sourceInFrame = Math.min(clip.sourceInFrame, Math.max(0, nextFrames - 1))
  const maxDuration = Math.max(1, nextFrames - sourceInFrame)
  const durationInFrames = Math.min(clip.durationInFrames, maxDuration)
  const shift = durationInFrames - clip.durationInFrames
  const ripple = entry.track.id === doc.magneticTrackId && shift !== 0
  const pair = originalAudio(doc, id)
  const updated = mapClips(doc, current => {
    if (current.id === id && current.kind === "video") {
      return {
        ...current,
        asset: { url: nextUrl, name: nextName ?? current.asset.name },
        sourceInFrame,
        sourceFrames: nextFrames,
        durationInFrames,
      }
    }
    if (ripple && entry.track.clips.some(item => item.id === current.id) && current.startFrame > clip.startFrame) {
      return { ...current, startFrame: Math.max(0, current.startFrame + shift) }
    }
    if (pair && current.id === pair.id && current.kind === "audio" && audioMode === "replace" && nextAudioUrl) {
      return {
        ...current,
        asset: { url: nextAudioUrl, name: (nextName ?? clip.asset.name) + " 原声" },
        sourceInFrame,
        sourceFrames: nextFrames,
        durationInFrames,
      }
    }
    return current
  })
  return syncOriginals(updated)
}

// 替换沿用目标片段的身份、轨道位置和时长。
export function replaceClip(doc: EditDoc, id: string, incoming: EditClip): EditDoc {
  const entry = findClip(doc, id)
  if (!entry || !matches(entry.track, incoming)) return doc
  const { clip } = entry
  const timing = { id, originId: clip.originId, startFrame: clip.startFrame, durationInFrames: clip.durationInFrames }
  const position = "transform" in clip ? clip.transform : undefined
  const sound = "volume" in clip ? { volume: clip.volume, muted: clip.muted } : {}
  const sourceInFrame = "sourceInFrame" in clip && clip.kind === incoming.kind ? clip.sourceInFrame : 0
  if ("sourceFrames" in incoming && sourceInFrame + timing.durationInFrames > incoming.sourceFrames) return doc
  const replacement = {
    ...incoming, ...timing, ...sound,
    ...("fit" in clip && (incoming.kind === "image" || incoming.kind === "video") ? { fit: clip.fit } : {}),
    ...(clip.kind === "audio" ? { subtitleId: clip.subtitleId } : {}),
    ...((incoming.kind === "image" || incoming.kind === "video") && position ? { transform: position } : {}),
    ...(incoming.kind === "image" && clip.kind === "image" ? { scene: clip.scene } : {}),
    ...("sourceFrames" in incoming ? { sourceInFrame } : {}),
  }
  return mapClips(doc, (item) => item.id === id ? replacement : item)
}

// 修改属性区的片段字段，时间约束仍由剪辑命令维护。
export function updateClip(doc: EditDoc, id: string, change: (clip: EditClip) => EditClip): EditDoc {
  return mapClips(doc, (clip) => clip.id === id ? change(clip) : clip)
}

// 拖动边缘吸附到播放头和未选片段边界。
export function snapFrame(doc: EditDoc, frame: number, playhead: number, excluded: ReadonlySet<string>, tolerance: number) {
  let result = frame
  let nearest = tolerance + 1
  const anchors = [playhead, ...doc.tracks.flatMap((track) =>
    (track.clips as EditClip[]).flatMap((clip) => excluded.has(clip.id) ? [] : [clip.startFrame, clipEnd(clip)]))]
  for (const anchor of anchors) {
    const distance = Math.abs(frame - anchor)
    if (distance <= tolerance && distance < nearest) {
      result = anchor
      nearest = distance
    }
  }
  return result
}

// 用半开区间判断跨轨落点。
function fits(track: EditTrack, clip: EditClip) {
  return track.clips.every((c) => clipEnd(c) <= clip.startFrame || c.startFrame >= clipEnd(clip))
}

// 限定不同类别的片段可放入的轨道。
function matches(track: EditTrack, clip: EditClip) {
  if (track.kind === "visual") return clip.kind === "image" || clip.kind === "video"
  if (track.kind === "subtitle") return clip.kind === "subtitle"
  return clip.kind === "audio"
}

// 共享映射保留无变化文档的引用，避免空操作进入撤销历史。
function mapClips(doc: EditDoc, update: (clip: EditClip) => EditClip): EditDoc {
  let changed = false
  const tracks = doc.tracks.map((track) => {
    const clips = (track.clips as EditClip[]).map(update)
    if (clips.every((clip, index) => clip === track.clips[index])) return track
    changed = true
    return setClips(track, clips)
  })
  return changed ? { ...doc, tracks } : doc
}

// 新生成的音频从头播放。旁白保留完整台词，配乐以原片段或成片长度为上限。
export function applyGeneratedAudio(doc: EditDoc, kind: "voice" | "music", incoming: Extract<EditClip, { kind: "audio" }>, targetId?: string, spokenText?: string): EditDoc {
  const track = doc.tracks.find((row) => row.kind === kind)
  if (!track || (track.kind !== "music" && track.kind !== "voice")) return doc
  const target = targetId ? findClip(doc, targetId)?.clip : undefined
  if (targetId && !target) return doc
  const subtitle = target?.kind === "subtitle" && kind === "voice" ? target : undefined
  const original = subtitle
    ? track.clips.find((item) => item.subtitleId === subtitle.id || (item.subtitleId === undefined && item.originId && item.originId === subtitle.originId && item.startFrame === subtitle.startFrame))
    : track.clips.find((item) => item.id === targetId)
  if (target && !subtitle && !original) return doc
  const limit = original?.durationInFrames ?? editDuration(doc)
  const clip = {
    ...incoming, subtitleId: subtitle?.id ?? original?.subtitleId, id: original?.id ?? incoming.id, originId: target?.originId,
    startFrame: target?.startFrame ?? (kind === "music" ? 0 : incoming.startFrame),
    sourceInFrame: 0, volume: original?.volume ?? (kind === "music" ? 0.2 : 1), muted: original?.muted ?? false,
    durationInFrames: kind === "music" && limit > 1 ? Math.min(limit, incoming.sourceFrames) : incoming.sourceFrames,
  }
  if (kind === "voice") {
    const linked = original?.subtitleId ? findClip(doc, original.subtitleId)?.clip : undefined
    const line = subtitle ?? (linked?.kind === "subtitle" ? linked : undefined)
    const captions = doc.tracks.find((row) => row.kind === "subtitle")
    if (captions && (line || spokenText)) {
      // 新增旁白直接产生同起止的字幕，重配沿用字幕身份。
      const caption = {
        id: line?.id ?? "subtitle-" + clip.id, kind: "subtitle" as const, originId: line?.originId,
        text: subtitle?.text ?? spokenText ?? line?.text ?? "",
        startFrame: clip.startFrame, durationInFrames: clip.durationInFrames,
      }
      const voice = { ...clip, subtitleId: caption.id }
      const previous = line ?? original
      const delta = previous ? clip.durationInFrames - previous.durationInFrames : 0
      const boundary = previous ? clipEnd(previous) : 0
      const tracks = doc.tracks.map((row) => {
        if (row !== track && row !== captions && !(row.kind === "visual" && row.id === "picture")) return row
        const clips = (row.clips as EditClip[]).map((item): EditClip => {
          if (item === line) return caption
          if (item === original) return voice
          if (!delta) return item
          // 仅重排初稿插画，保留独立视频、叠加层与音乐的位置。
          if (row.kind === "visual" && !(item.kind === "image" && item.scene)) return item
          if (item.startFrame >= boundary) return { ...item, startFrame: item.startFrame + delta }
          if (item.kind === "image" && item.scene && clipEnd(item) >= boundary && item.startFrame <= caption.startFrame) {
            return { ...item, durationInFrames: item.durationInFrames + delta,
              scene: { ...item.scene, durationInFrames: item.scene.durationInFrames + delta } }
          }
          return item
        })
        if (row === track && !original) clips.push(voice)
        if (row === captions && !line) clips.push(caption)
        return setClips(row, clips)
      })
      const next = { ...doc, tracks }
      // 手工剪辑有冲突时保留原稿，整批入轨也能安全撤销。
      return editDocSchema.safeParse(next).success ? next : doc
    }
  }
  // 禁止长旁白覆盖下一句或把配乐挤到片尾。
  if (track.clips.some((item) => item !== original && clipEnd(item) > clip.startFrame && item.startFrame < clipEnd(clip))) return doc
  return original ? mapClips(doc, (item) => item.id === original.id ? clip : item) : insertClip(doc, track.id, clip)
}
