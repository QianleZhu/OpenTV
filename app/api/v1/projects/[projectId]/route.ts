import { z } from "zod"
import { verifyAccessToken } from "@/lib/canvas/access-token"
import {
  ProjectAccessError,
  deleteTokenProject,
  getTokenProject,
  updateTokenProject,
} from "@/lib/canvas/token-projects"

const updateSchema = z.object({
  name: z.string().trim().min(1, "项目名称不能为空").max(60, "项目名称最多 60 个字符"),
})

type Context = { params: Promise<{ projectId: string }> }

export async function GET(request: Request, { params }: Context) {
  const { projectId } = await params
  const auth = await verifyAccessToken(request)
  if (!auth.ok) return auth.response
  try {
    return Response.json(await getTokenProject(auth.ctx, projectId))
  } catch (error) {
    if (error instanceof ProjectAccessError) {
      return Response.json({ error: error.message }, { status: error.status })
    }
    throw error
  }
}

export async function PATCH(request: Request, { params }: Context) {
  const { projectId } = await params
  const auth = await verifyAccessToken(request)
  if (!auth.ok) return auth.response
  const parsed = updateSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "参数不合法" }, { status: 400 })
  }
  try {
    return Response.json(await updateTokenProject(auth.ctx, projectId, parsed.data))
  } catch (error) {
    if (error instanceof ProjectAccessError) {
      return Response.json({ error: error.message }, { status: error.status })
    }
    throw error
  }
}

export async function DELETE(request: Request, { params }: Context) {
  const { projectId } = await params
  const auth = await verifyAccessToken(request)
  if (!auth.ok) return auth.response
  try {
    return Response.json(await deleteTokenProject(auth.ctx, projectId))
  } catch (error) {
    if (error instanceof ProjectAccessError) {
      return Response.json({ error: error.message }, { status: error.status })
    }
    throw error
  }
}
