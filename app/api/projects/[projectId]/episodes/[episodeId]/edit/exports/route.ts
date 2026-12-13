// 当前集的 MP4 导出列表及提交入口。
import { z } from "zod"
import { requireProjectAccess } from "@/lib/projects/access"
import { exportStatus, listExports, queueExport } from "@/lib/workflow/export-store"
import { getEpisode } from "@/lib/workflow/store"

type Context = { params: Promise<{ projectId: string; episodeId: string }> }
const submit = z.object({ revision: z.int().positive() })

// 刷新或重新进剪辑时，恢复这一集近期的导出任务。
export async function GET(request: Request, { params }: Context) {
  const { projectId, episodeId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  if (!await getEpisode(projectId, episodeId)) return Response.json({ error: "集不存在" }, { status: 404 })
  const jobs = await listExports(projectId, episodeId)
  return Response.json({ jobs: jobs.map(exportStatus) })
}

// 提交后立即返回任务 ID，实际渲染交由后台执行器。
export async function POST(request: Request, { params }: Context) {
  const { projectId, episodeId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const parsed = submit.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: "缺少剪辑稿版本" }, { status: 400 })
  const job = await queueExport(projectId, episodeId, parsed.data.revision)
  return job
    ? Response.json({ job: exportStatus(job) }, { status: 202 })
    : Response.json({ error: "剪辑稿版本已变化，请确认最新剪辑后重新导出" }, { status: 409 })
}
