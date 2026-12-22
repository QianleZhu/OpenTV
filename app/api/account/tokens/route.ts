import { z } from "zod"
import { auth } from "@/lib/auth"
import { encryptSecret } from "@/lib/crypto/secret"
import { prisma } from "@/lib/db"
import { jsonError } from "@/lib/http"

const scopesSchema = z.object({
  scopes: z
    .array(z.enum(["read", "edit", "delete", "assets:read", "assets:upload", "skills:read"]))
    .refine(values => values.includes("read"), "必须包含读取权限"),
})

// 登录用户管理本人的用户级 CLI / MCP 访问令牌（不绑定单个项目，按组织成员权限访问任意项目）。
async function manage(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return jsonError("未登录", 401)
  const where = { userId: session.user.id, projectId: null }

  if (request.method === "GET") {
    const items = await prisma.canvasAccessToken.findMany({
      where,
      orderBy: { createdAt: "desc" },
      select: { id: true, scopes: true, createdAt: true },
    })
    return Response.json(items, { headers: { "Cache-Control": "no-store" } })
  }

  if (request.method === "DELETE") {
    const id = new URL(request.url).searchParams.get("id")
    if (!id) return jsonError("缺少令牌编号", 400)
    return Response.json(await prisma.canvasAccessToken.deleteMany({ where: { ...where, id } }))
  }

  const parsed = scopesSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return jsonError("请选择授权范围", 400)
  const row = await prisma.canvasAccessToken.create({
    data: { ...where, ...parsed.data },
    select: { id: true, scopes: true, createdAt: true },
  })
  return Response.json(
    { id: row.id, token: encryptSecret("canvas:" + row.id) },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  )
}

export { manage as GET, manage as POST, manage as DELETE }
