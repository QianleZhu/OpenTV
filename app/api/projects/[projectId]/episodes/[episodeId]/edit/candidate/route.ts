// 定向生成一份候选素材，剪辑稿和初稿都继续使用原素材。
import { followImages, submit } from "@/lib/workflow/tasks/queue"
import { z } from "zod"
import { withProjectAi } from "@/lib/credentials/route"
import { resolveStylePackSpec } from "@/lib/prompts/store"
import { findClip } from "@/lib/workflow/edit-commands"
import { readEdit } from "@/lib/workflow/edit-store"

import { getEpisode, getOrCreateShow } from "@/lib/workflow/store"


import { editDuration, EDIT_FPS } from "@/lib/workflow/edit-schema"

const requestSchema = z.object({ follow: z.enum(["video", "review"]).optional(), followPrompt: z.string().max(1000).optional(), clipId: z.string().min(1).optional(), audioTrack: z.enum(["voice", "music"]).optional(), prompt: z.string().trim().min(1).max(3000) })

// 使用剪辑稿固定的画幅与风格生成选中画面的新版本。
export const POST = withProjectAi(async (request, { projectId, session }) => {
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
    const scope = { projectId, episodeId, userId: session.user.id }
    const sourceUrl = target && target.kind !== "subtitle" ? target.asset?.url : undefined
    const show = await getOrCreateShow(projectId)
    if (audioTrack) {
      if (audioTrack === "music" && prompt.length > 1000) {
        return Response.json({ error: "配乐描述请控制在 1000 字以内" }, { status: 400 })
      }
      const seconds = (target?.durationInFrames ?? editDuration(edit.doc)) / EDIT_FPS
      // 字幕原文只从已保存的剪辑稿读取，模型不能改写台词。
      const subtitle = target?.kind === "subtitle" ? target : undefined
      if (subtitle && !subtitle.text.trim()) return Response.json({ error: "字幕为空" }, { status: 400 })
      return Response.json(await submit(scope, "audio", {
        clipId, sourceUrl, audioTrack, prompt, seconds, voice: show.narrationVoice, subtitleText: subtitle?.text,
      }, request.headers.get("x-tool-call-id") ?? undefined, clipId), { status: 202 })
    }
    if (!target) return Response.json({ error: "请选择画面" }, { status: 400 })
    const [style, episode] = await Promise.all([resolveStylePackSpec(edit.doc.style), getEpisode(projectId, episodeId)])
    const scene = episode?.doc.scenes.find((item) => item.id === target.originId)
    const refUrls = show.characters.flatMap((character) => scene?.characterIds.includes(character.id) && character.sheetUrl ? [character.sheetUrl] : [])
    const image = {
      aspect: edit.doc.aspect, prompt: `${style.imageDirection}\n${scene?.imagePrompt ?? ""}\n${prompt}`,
      model: style.imageModel, refUrls,
    }
    const key = request.headers.get("x-tool-call-id") ?? crypto.randomUUID()
    const { follow, followPrompt } = parsed.data
    if (!follow) return Response.json(await submit(scope, "image", { clipId, sourceUrl, prompt, image }, key, clipId), { status: 202 })
    // 一次确认固定整组生成范围，后续操作按已提交的任务编号调度。
    const sources = await Promise.all(Array.from({ length: follow === "review" ? 3 : 1 }, (_, index) =>
      submit(scope, "image", { clipId, sourceUrl, prompt, image }, key + "-" + index, clipId)))
    return Response.json(await followImages(scope, sources.map(source => source.taskId), follow, followPrompt || prompt, key), { status: 202 })
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "生成候选素材失败" }, { status: 502 })
  }
})
