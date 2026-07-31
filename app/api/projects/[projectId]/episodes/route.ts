// 集列表 / 新建一集。
//
// 「切换会话 = 切换集数」—— 所以这条同时也是「会话列表」,不另做一套。
import { NextRequest, NextResponse } from "next/server"
import { requireProjectAccess } from "@/lib/projects/access"
import { createEpisode, getOrCreateShow, listEpisodes } from "@/lib/workflow/store"

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  const [show, episodes] = await Promise.all([getOrCreateShow(projectId), listEpisodes(projectId)])
  return NextResponse.json({ show, episodes })
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  const body = (await request.json().catch(() => null)) as { title?: string } | null
  const episode = await createEpisode(projectId, body?.title)
  return NextResponse.json({ episode }, { status: 201 })
}
