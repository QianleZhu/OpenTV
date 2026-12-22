import { z } from "zod"
import { verifyAccessToken } from "@/lib/canvas/access-token"
import {
  ProjectAccessError,
  createTokenProject,
  listTokenProjects,
} from "@/lib/canvas/token-projects"
import { listCanvasModels } from "@/lib/canvas/validate"
import { PROJECT_KINDS, isProjectKind } from "@/lib/projects"

const createSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  kind: z.enum(PROJECT_KINDS).optional(),
  organizationId: z.string().min(1).optional(),
})

// 无需预先指定 projectId：用户级令牌列出/创建所属组织的任意项目；项目级令牌仅能看到绑定项目。
export async function GET(request: Request) {
  const auth = await verifyAccessToken(request)
  if (!auth.ok) return auth.response
  const query = new URL(request.url).searchParams
  if (query.get("resource") === "models") return Response.json(listCanvasModels())
  const kindParam = query.get("kind")
  const kind = kindParam && isProjectKind(kindParam) ? kindParam : undefined
  const items = await listTokenProjects(auth.ctx, kind)
  return Response.json({
    userId: auth.ctx.userId,
    scopes: auth.ctx.scopes,
    boundProjectId: auth.ctx.boundProjectId,
    items,
  })
}

export async function POST(request: Request) {
  const auth = await verifyAccessToken(request)
  if (!auth.ok) return auth.response
  const parsed = createSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "参数不合法" }, { status: 400 })
  }
  try {
    const project = await createTokenProject(auth.ctx, parsed.data)
    return Response.json(project, { status: 201 })
  } catch (error) {
    if (error instanceof ProjectAccessError) {
      return Response.json({ error: error.message }, { status: error.status })
    }
    throw error
  }
}
