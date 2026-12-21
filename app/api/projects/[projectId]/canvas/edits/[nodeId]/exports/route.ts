import { z } from "zod"
import { prisma } from "@/lib/db"
import { requireProjectAccess } from "@/lib/projects/access"
import { getPresignedDownloadUrl } from "@/lib/storage/presign"
import { editDocSchema } from "@/lib/workflow/edit-schema"

type Context = { params: Promise<{ projectId: string; nodeId: string }> }
const summary = { id: true, status: true, error: true, revision: true, progress: true }

// 固定点击时的工程快照，复用全站单并发队列和私有文件下载权限。
async function exportsRoute(request: Request, { params }: Context) {
  const { projectId, nodeId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const owner = { canvasProjectId: projectId, canvasNodeId: nodeId }
  if (request.method === "POST") {
    const body = z.object({ version: z.int().positive() }).safeParse(await request.json().catch(() => null))
    if (!body.success) return Response.json({ error: "缺少剪辑版本" }, { status: 400 })
    const row = await prisma.canvasEdit.findFirst({ where: { projectId, nodeId, version: body.data.version } })
    if (!row) return Response.json({ error: "剪辑版本已更新" }, { status: 409 })
    const job = await prisma.episodeExportJob.create({
      data: { ...owner, revision: row.version, snapshot: editDocSchema.parse(row.doc) }, select: summary,
    })
    return Response.json(job, { status: 202 })
  }
  const id = new URL(request.url).searchParams.get("download")
  if (id) {
    const job = await prisma.episodeExportJob.findFirst({ where: { ...owner, id, status: "completed" } })
    if (!job?.storageKey) return Response.json({ error: "导出文件不存在" }, { status: 404 })
    return Response.redirect(await getPresignedDownloadUrl(job.storageKey, 300, 'attachment; filename="canvas.mp4"'))
  }
  return Response.json(await prisma.episodeExportJob.findFirst({ where: owner, orderBy: { createdAt: "desc" }, select: summary }))
}

export { exportsRoute as POST, exportsRoute as GET }
