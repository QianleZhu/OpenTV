// 固定依赖直接使用上游素材，只有评选请求才调用视觉模型。
import { streamText } from "ai"
import type { WorkflowTask } from "@prisma/client"
import { getAgentModel } from "@/lib/ai/agent-model"
import { generateVideo } from "@/lib/script/video"
import type { EditCandidate } from "../edit-candidate"
import { getOrCreateShow } from "../store"
import { tasks } from "./queue"

// 按用户指定的顺序收集实际图片，缺失任务单独返回。
export async function follow(task: Pick<WorkflowTask, "id" | "type" | "projectId" | "episodeId" | "userId" | "input" | "providerTaskId">) {
  const { ids, prompt } = task.input as { ids: string[]; prompt: string }
  const rows = await tasks.findMany({ where: { id: { in: ids }, episodeId: task.episodeId, userId: task.userId } })
  const missing: string[] = []
  const images = ids.flatMap(id => {
    const row = rows.find(item => item.id === id)
    const image = (row?.result as { candidates?: EditCandidate[] } | null)?.candidates?.find(item => item.kind === "image")
    if (!image) missing.push(id)
    return image ? [image] : []
  })
  if (!images.length) throw new Error("没有可用图片，请先补齐上游任务")
  const show = await getOrCreateShow(task.projectId)
  if (task.type === "video") {
    const source = images[0]
    const url = await generateVideo(task.projectId, {
      mode: "ref", imageUrls: [source.url], prompt, aspectRatio: show.aspect,
    }, async providerTaskId => {
      await tasks.update({ where: { id: task.id }, data: { providerTaskId } })
    }, task.providerTaskId ?? undefined)
    return { candidates: [{ ...source, kind: "video", url, name: "图生视频" }] }
  }
  const review = streamText({
    model: getAgentModel(show.chatModel || undefined),
    messages: [{ role: "user", content: [
      { type: "text", text: "按图片顺序编号，推荐最符合以下要求的一张并简述理由。" + prompt },
      ...images.map(image => ({ type: "image" as const, image: new URL(image.url) })),
    ] }],
  })
  const recommendation = await review.text
  if (!recommendation) throw new Error("未获得图片评审结果，请检查节目模型是否支持图片")
  return { candidates: images, missing, recommendation }
}
