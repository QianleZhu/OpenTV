// 显式生产入口与对话工具共用同一任务，不在请求生命周期内运行管线。
import { z } from "zod"
import { withProjectAi } from "@/lib/credentials/route"
import { getEpisode } from "@/lib/workflow/store"
import { scheduleProduction } from "@/lib/workflow/tasks/queue"

export const POST = withProjectAi(async (request, { projectId, session }) => {
  const episodeId = request.nextUrl.pathname.split("/").at(-2)!
  const input = z.object({
    phase: z.enum(["all", "script", "characters", "render", "voice"]),
    targetSeconds: z.number().min(15).max(600).default(60),
    topic: z.string().optional(), extra: z.string().optional(), feedback: z.string().optional(),
  }).safeParse(await request.json().catch(() => null))
  if (!input.success || !(await getEpisode(projectId, episodeId))) return new Response(null, { status: 400 })
  const all = input.data.phase === "all"
  const result = await scheduleProduction({ projectId, episodeId, userId: session.user.id }, {
    ...input.data, phase: all ? "script" : input.data.phase, mode: all ? "auto" : "step",
  })
  return Response.json(result, { status: "error" in result ? 409 : 202 })
})
