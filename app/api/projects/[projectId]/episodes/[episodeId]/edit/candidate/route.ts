// 定向生成一份候选素材，剪辑稿和初稿都继续使用原素材。
import { z } from "zod"
import { withProjectAi } from "@/lib/credentials/route"
import { resolveStylePackSpec } from "@/lib/prompts/store"
import { findClip } from "@/lib/workflow/edit-commands"
import { readEdit } from "@/lib/workflow/edit-store"
import { generateSceneImage } from "@/lib/workflow/image"
import { getEpisode, getOrCreateShow } from "@/lib/workflow/store"
import type { EditCandidate } from "@/lib/workflow/edit-candidate"
import { synthesizeVoice } from "@/lib/workflow/speech"
import { EDIT_FPS } from "@/lib/workflow/edit-schema"

const requestSchema = z.object({ clipId: z.string().min(1), prompt: z.string().trim().min(1).max(3000) })

// 使用剪辑稿固定的画幅与风格生成选中画面的新版本。
export const POST = withProjectAi(async (request, { projectId }) => {
  const episodeId = request.nextUrl.pathname.split("/").at(-3) ?? ""
  const parsed = requestSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: "缺少目标片段或生成描述" }, { status: 400 })
  const { clipId, prompt } = parsed.data
  const edit = await readEdit(projectId, episodeId)
  const target = edit && findClip(edit.doc, clipId)?.clip
  if (!target || !edit) {
    return Response.json({ error: "请选择一个可替换的片段" }, { status: 404 })
  }
  try {
    const show = await getOrCreateShow(projectId)
    if (target.kind === "audio" || target.kind === "subtitle") {
      const voice = await synthesizeVoice(projectId, prompt, show.narrationVoice)
      return Response.json({
        clipId, kind: "audio", url: voice.audioUrl, name: "Agent 候选配音",
        sourceFrames: Math.max(1, Math.floor(voice.durationSec * EDIT_FPS)),
      } satisfies EditCandidate)
    }
    const [style, episode] = await Promise.all([resolveStylePackSpec(edit.doc.style), getEpisode(projectId, episodeId)])
    const scene = episode?.doc.scenes.find((item) => item.id === target.originId)
    const refUrls = show.characters.flatMap((character) => scene?.characterIds.includes(character.id) && character.sheetUrl ? [character.sheetUrl] : [])
    const url = await generateSceneImage(projectId, {
      aspect: edit.doc.aspect, prompt: `${style.imageDirection}\n${scene?.imagePrompt ?? ""}\n${prompt}`,
      model: style.imageModel, refUrls,
    })
    return Response.json({ clipId, kind: "image", url, name: "Agent 候选画面" } satisfies EditCandidate)
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "生成候选素材失败" }, { status: 502 })
  }
})
