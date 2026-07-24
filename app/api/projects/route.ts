import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { resolveActiveOrganization } from "@/lib/active-org"
import {
  buildProjectSlugCandidates,
  createProjectSchema,
  createProjectWithUniqueSlug,
  pickCover,
} from "@/lib/projects"

export async function POST(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) {
    return NextResponse.json({ error: "未登录" }, { status: 401 })
  }

  const parsed = createProjectSchema.safeParse(await request.json())
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? "参数不合法"
    return NextResponse.json({ error: message }, { status: 400 })
  }

  const organizationId = await resolveActiveOrganization(
    {
      userId: session.user.id,
      activeOrganizationId: session.session.activeOrganizationId,
    },
    prisma,
  )
  if (!organizationId) {
    return NextResponse.json({ error: "没有可用的工作区" }, { status: 403 })
  }

  const project = await createProjectWithUniqueSlug(
    {
      organizationId,
      name: parsed.data.name,
      topic: parsed.data.topic || undefined,
      cover: pickCover(),
      createdById: session.user.id,
      kind: parsed.data.kind,
    },
    buildProjectSlugCandidates(parsed.data.name, session.user.id),
    prisma,
  )

  // 画布形态:同时建一张空画布(1:1)。workflow 形态暂不预建任何东西
  if (parsed.data.kind === "canvas") {
    await prisma.canvas.create({
      data: {
        projectId: project.id,
        graph: { nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } },
      },
    })
  }

  await prisma.auditLog.create({
    data: {
      organizationId,
      actorId: session.user.id,
      action: "project.create",
      targetType: "Project",
      targetId: project.id,
      metadata: { name: project.name, slug: project.slug },
    },
  })

  return NextResponse.json(
    { id: project.id, name: project.name, kind: parsed.data.kind },
    { status: 201 },
  )
}
