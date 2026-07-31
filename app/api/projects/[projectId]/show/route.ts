// 节目设定(画幅 / 风格包 / 音色 / 片头模板 / 角色库)。
//
// 这些是**跨集共享**的:一档节目几十集用同一套。改这里等于改整档节目的呈现,
// 所以是 PATCH(局部更新)—— 改画幅不该把音色一起覆盖掉。
import { NextRequest, NextResponse } from "next/server"
import { requireProjectAccess } from "@/lib/projects/access"
import { getOrCreateShow, updateShow } from "@/lib/workflow/store"
import { showSettingsSchema } from "@/lib/video-dsl/schema"

type Ctx = { params: Promise<{ projectId: string }> }

export async function GET(request: NextRequest, { params }: Ctx) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  return NextResponse.json({ show: await getOrCreateShow(projectId) })
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  const body = await request.json().catch(() => null)
  const parsed = showSettingsSchema.partial().safeParse(body)
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    return NextResponse.json(
      { error: `节目设定不合法:${first?.path.join(".") || "(根)"} ${first?.message ?? ""}`.trim() },
      { status: 400 },
    )
  }

  return NextResponse.json({ show: await updateShow(projectId, parsed.data) })
}
