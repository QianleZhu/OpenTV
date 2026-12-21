import { Prisma } from "@prisma/client"
import { z } from "zod"
import { prisma } from "@/lib/db"
import { requireProjectAccess } from "@/lib/projects/access"
import { editDocSchema } from "@/lib/workflow/edit-schema"

const input = z.object({ version: z.int().nonnegative(), doc: editDocSchema })
type Context = { params: Promise<{ projectId: string; nodeId: string }> }

// 成片独立存档，版本零只允许创建，旧窗口不能覆盖最新时间轴。
async function edit(request: Request, { params }: Context) {
  const key = await params
  const gate = await requireProjectAccess(request, key.projectId)
  if (!gate.ok) return gate.response
  if (gate.project.kind !== "canvas") return Response.json({ error: "仅支持画布项目" }, { status: 400 })
  if (request.method === "GET") {
    const row = await prisma.canvasEdit.findUnique({ where: { projectId_nodeId: key } })
    return row ? Response.json(row) : Response.json({ error: "剪辑工程不存在" }, { status: 404 })
  }
  const parsed = input.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: "时间轴有重叠或取用范围无效" }, { status: 400 })
  const { version, doc } = parsed.data
  if (version === 0) {
    try {
      await prisma.canvasEdit.create({ data: { ...key, doc } })
      return Response.json({ version: 1 })
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error
    }
  } else {
    const { count } = await prisma.canvasEdit.updateMany({ where: { ...key, version },
      data: { doc, version: { increment: 1 } } })
    if (count) return Response.json({ version: version + 1 })
  }
  return Response.json({ error: "工程已在其他窗口更新，请保留当前稿" }, { status: 409 })
}

export { edit as GET, edit as PUT }
