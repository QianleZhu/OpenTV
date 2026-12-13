// 定向生成一份候选素材，剪辑稿和初稿都继续使用原素材。
import { z } from "zod"
import { withProjectAi } from "@/lib/credentials/route"
import { resolveStylePackSpec } from "@/lib/prompts/store"
import { findClip } from "@/lib/workflow/edit-commands"
import { readEdit } from "@/lib/workflow/edit-store"
import { generateSceneImage } from "@/lib/workflow/image"
import { getEpisode, getOrCreateShow } from "@/lib/workflow/store"
import type { EditCandidate } from "@/lib/workflow/edit-candidate"

const requestSchema = z.object({ clipId: z.string().min(1), prompt: z.string().trim().min(1).max(3000) })

// 使用剪辑稿固定的画幅与风格生成选中画面的新版本。
export const POST = withProjectAi(async (request, { projectId }) => {
  const episodeId = request.nextUrl.pathname.split("/").at(-3) ?? ""
  const parsed = requestSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: "缺少目标片段或生成描述" }, { status: 400 })
  const { clipId, prompt } = parsed.data
  const edit = await readEdit(projectId, episodeId)
  const target = edit && findClip(edit.doc, clipId)?.clip
  if (!target || !edit || (target.kind !== "image" && target.kind !== "video")) {
    return Response.json({ error: "请选择一个可替换的画面片段" }, { status: 404 })
  }
  const [style, episode, show] = await Promise.all([
    resolveStylePackSpec(edit.doc.style), getEpisode(projectId, episodeId), getOrCreateShow(projectId),
  ])
  const scene = episode?.doc.scenes.find((item) => item.id === target.originId)
  const refUrls = show.characters.flatMap((character) => scene?.characterIds.includes(character.id) && character.sheetUrl ? [character.sheetUrl] : [])
  try {
    const url = await generateSceneImage(projectId, {
      aspect: edit.doc.aspect, prompt: `${style.imageDirection}\n${scene?.imagePrompt ?? ""}\n${prompt}`,
      model: style.imageModel, refUrls,
    })
    return Response.json({ clipId, kind: "image", url, name: "Agent 候选画面" } satisfies EditCandidate)
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "生成候选画面失败" }, { status: 502 })
  }
})
