// 查询、下载或重试指定集的导出任务。
import { NextRequest, NextResponse } from "next/server"
import { requireProjectAccess } from "@/lib/projects/access"
import { getPresignedDownloadUrl } from "@/lib/storage/presign"
import { exportStatus, readExport, retryExport } from "@/lib/workflow/export-store"

type Context = { params: Promise<{ projectId: string; episodeId: string; jobId: string }> }

// 轮询时只返回任务状态，下载时签发短时私有对象链接。
export async function GET(request: NextRequest, { params }: Context) {
  const { projectId, episodeId, jobId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const job = await readExport(projectId, episodeId, jobId)
  if (!job) return Response.json({ error: "导出任务不存在" }, { status: 404 })
  if (!request.nextUrl.searchParams.has("download")) return Response.json({ job: exportStatus(job) })
  if (!job.storageKey || job.status !== "completed") return Response.json({ error: "成片尚未生成" }, { status: 409 })
  const url = await getPresignedDownloadUrl(job.storageKey, 900, `attachment; filename="episode-r${job.revision}.mp4"`)
  return NextResponse.redirect(url, { status: 303, headers: { "Cache-Control": "private, no-store" } })
}

// 将失败任务送回队列，保留提交时的剪辑快照。
export async function POST(request: Request, { params }: Context) {
  const { projectId, episodeId, jobId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const result = await retryExport(projectId, episodeId, jobId)
  if (!result.count) return Response.json({ error: "任务不存在或状态已变化" }, { status: 409 })
  const job = await readExport(projectId, episodeId, jobId)
  return job
    ? Response.json({ job: exportStatus(job) }, { status: 202 })
    : Response.json({ error: "导出任务不存在" }, { status: 404 })
}
