// 定向生成一份候选素材，剪辑稿和初稿都继续使用原素材。
import { z } from "zod"
import { withProjectAi } from "@/lib/credentials/route"
import { resolveStylePackSpec } from "@/lib/prompts/store"
import { findClip } from "@/lib/workflow/edit-commands"
import { readEdit } from "@/lib/workflow/edit-store"
import { generateSceneImage } from "@/lib/workflow/image"
import { getEpisode, getOrCreateShow } from "@/lib/workflow/store"
import type { EditCandidate } from "@/lib/workflow/edit-candidate"
import { synthesizeMusic, synthesizeVoice } from "@/lib/workflow/speech"
import { editDuration, EDIT_FPS } from "@/lib/workflow/edit-schema"

const requestSchema = z.object({ clipId: z.string().min(1).optional(), audioTrack: z.enum(["voice", "music"]).optional(), prompt: z.string().trim().min(1).max(3000) })

// 使用剪辑稿固定的画幅与风格生成选中画面的新版本。
export const POST = withProjectAi(async (request, { projectId }) => {
  const episodeId = request.nextUrl.pathname.split("/").at(-3) ?? ""
  const parsed = requestSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: "缺少目标片段或生成描述" }, { status: 400 })
  const { clipId, prompt } = parsed.data
  const edit = await readEdit(projectId, episodeId)
  const entry = edit && clipId ? findClip(edit.doc, clipId) : undefined
  if (!edit || (clipId && !entry) || (!clipId && !parsed.data.audioTrack)) {
    return Response.json({ error: "请重新选择剪辑目标" }, { status: 404 })
  }
  // 替换时以已保存的轨道为准，避免把配乐要求送去朗读。
  const target = entry?.clip
  const audioTrack = entry ? entry.track.kind === "music" ? "music"
    : target?.kind === "audio" || target?.kind === "subtitle" ? "voice" : undefined
    : parsed.data.audioTrack
  try {
    const show = await getOrCreateShow(projectId)
    if (audioTrack) {
      if (audioTrack === "music" && prompt.length > 1000) {
        return Response.json({ error: "配乐描述请控制在 1000 字以内" }, { status: 400 })
      }
      const seconds = (target?.durationInFrames ?? editDuration(edit.doc)) / EDIT_FPS
      // 字幕原文只从已保存的剪辑稿读取，模型不能改写台词。
      const subtitle = target?.kind === "subtitle" ? target : undefined
      if (subtitle && !subtitle.text.trim()) return Response.json({ error: "字幕为空" }, { status: 400 })
      const versions = audioTrack === "music"
        ? await synthesizeMusic(projectId, prompt, seconds)
        : [await synthesizeVoice(projectId, subtitle?.text ?? prompt, show.narrationVoice)]
      return Response.json(versions.map((version, index): EditCandidate => ({
        clipId, audioTrack, kind: "audio", url: version.audioUrl,
        name: audioTrack === "music" ? "背景音乐 " + (index + 1) : "候选配音",
        subtitleText: subtitle?.text,
        // 人声保留完整尾音，背景音乐仍限制在可取用范围内。
        spokenText: audioTrack === "voice" ? subtitle?.text ?? prompt : undefined,
        sourceFrames: Math.max(1, (audioTrack === "voice" ? Math.ceil : Math.floor)(version.durationSec * EDIT_FPS)),
      })))
    }
    if (!target) return Response.json({ error: "请选择画面" }, { status: 400 })
    const [style, episode] = await Promise.all([resolveStylePackSpec(edit.doc.style), getEpisode(projectId, episodeId)])
    const scene = episode?.doc.scenes.find((item) => item.id === target.originId)
    const refUrls = show.characters.flatMap((character) => scene?.characterIds.includes(character.id) && character.sheetUrl ? [character.sheetUrl] : [])
    const url = await generateSceneImage(projectId, {
      aspect: edit.doc.aspect, prompt: `${style.imageDirection}\n${scene?.imagePrompt ?? ""}\n${prompt}`,
      model: style.imageModel, refUrls,
    })
    return Response.json([{ clipId, kind: "image", url, name: "Agent 候选画面" } satisfies EditCandidate])
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "生成候选素材失败" }, { status: 502 })
  }
})
