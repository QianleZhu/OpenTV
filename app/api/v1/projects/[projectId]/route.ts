import { verifyAccessToken } from "@/lib/canvas/access-token"
import {
  ProjectAccessError,
  deleteTokenProject,
  getTokenProject,
} from "@/lib/canvas/token-projects"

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
