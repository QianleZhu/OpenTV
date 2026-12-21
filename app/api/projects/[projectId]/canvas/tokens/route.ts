import { prisma } from "@/lib/db"
import { encryptSecret } from "@/lib/crypto/secret"
import { requireProjectAccess } from "@/lib/projects/access"
import { z } from "zod"

type Context = { params: Promise<{ projectId: string }> }
const scopes = z.object({ scopes: z.array(z.enum(["read", "edit", "delete", "assets:read", "assets:upload", "skills:read"])).refine(values => values.includes("read")) })

// 登录用户仅能管理本人在当前项目签发的授权。
async function manage(request: Request, { params }: Context) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  if (gate.project.kind !== "canvas") return Response.json({ error: "仅支持画布项目" }, { status: 400 })
  const where = { projectId, userId: gate.session.user.id }
  if (request.method === "GET") {
    return Response.json(await prisma.canvasAccessToken.findMany({ where, orderBy: { createdAt: "desc" } }))
  }
  if (request.method === "DELETE") {
    const id = new URL(request.url).searchParams.get("id")
    if (!id) return Response.json({ error: "缺少授权编号" }, { status: 400 })
    return Response.json(await prisma.canvasAccessToken.deleteMany({ where: { ...where, id } }))
  }
  const parsed = scopes.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: "请选择授权范围" }, { status: 400 })
  const row = await prisma.canvasAccessToken.create({ data: { ...where, ...parsed.data } })
  return Response.json({ token: encryptSecret("canvas:" + row.id) }, { headers: { "Cache-Control": "no-store" } })
}

export { manage as GET, manage as POST, manage as DELETE }
