import { prisma } from "@/lib/db"
import { resolveActiveOrganization } from "@/lib/active-org"
import { defaultProjectName, type ProjectKind } from "@/lib/projects"
import { findAccessibleProject } from "@/lib/projects/access"
import type { AccessTokenContext } from "./access-token"

export class ProjectAccessError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

// 列出当前用户有权访问的全部有效项目。
export async function listTokenProjects(auth: AccessTokenContext, kind?: ProjectKind) {
  const items = await prisma.project.findMany({
    where: {
      deletedAt: null,
      ...(kind ? { kind } : {}),
      organization: {
        deletedAt: null,
        members: { some: { userId: auth.userId, deletedAt: null } },
      },
    },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      name: true,
      kind: true,
      organizationId: true,
      updatedAt: true,
      createdAt: true,
    },
  })
  return items.map(p => ({
    ...p,
    link: p.kind === "canvas" ? `/canvas/${p.id}` : `/workflow/${p.id}`,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  }))
}

// 读取单个项目详情；画布项目额外返回当前版本与节点/连线数量。
export async function getTokenProject(auth: AccessTokenContext, projectId: string) {
  const accessible = await findAccessibleProject(projectId, auth.userId)
  if (!accessible) throw new ProjectAccessError(404, "项目不存在或无权访问")
  const project = await prisma.project.findFirst({
    where: { id: projectId, deletedAt: null },
    select: {
      id: true,
      name: true,
      kind: true,
      organizationId: true,
      createdAt: true,
      updatedAt: true,
      canvas: { select: { updatedAt: true, graph: true } },
    },
  })
  if (!project) throw new ProjectAccessError(404, "项目不存在")
  const graph = project.canvas?.graph as { nodes?: unknown[]; edges?: unknown[] } | undefined
  return {
    id: project.id,
    name: project.name,
    kind: project.kind,
    organizationId: project.organizationId,
    link: project.kind === "canvas" ? `/canvas/${project.id}` : `/workflow/${project.id}`,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
    ...(project.kind === "canvas"
      ? {
          canvasVersion: project.canvas?.updatedAt.toISOString() ?? null,
          nodeCount: Array.isArray(graph?.nodes) ? graph.nodes.length : 0,
          edgeCount: Array.isArray(graph?.edges) ? graph.edges.length : 0,
        }
      : {}),
  }
}

// 创建项目，默认落到用户的个人/首个组织。
export async function createTokenProject(
  auth: AccessTokenContext,
  input: { name?: string; kind?: ProjectKind; organizationId?: string },
) {
  if (!auth.scopes.includes("edit")) throw new ProjectAccessError(403, "缺少编辑权限，无法创建项目")

  const kind: ProjectKind = input.kind ?? "canvas"
  const name = input.name?.trim() || defaultProjectName(kind)

  let organizationId: string | null = null
  if (input.organizationId) {
    const member = await prisma.member.findFirst({
      where: {
        userId: auth.userId,
        organizationId: input.organizationId,
        deletedAt: null,
        organization: { deletedAt: null },
      },
      select: { organizationId: true },
    })
    if (!member) throw new ProjectAccessError(403, "无权在该工作区创建项目")
    organizationId = member.organizationId
  } else {
    organizationId = await resolveActiveOrganization({ userId: auth.userId }, prisma)
  }
  if (!organizationId) throw new ProjectAccessError(403, "没有可用的工作区")

  const project = await prisma.project.create({
    data: { organizationId, name, kind, createdById: auth.userId },
    select: { id: true, name: true, kind: true, organizationId: true, createdAt: true, updatedAt: true },
  })

  if (kind === "canvas") {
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
      actorId: auth.userId,
      action: "project.create",
      targetType: "Project",
      targetId: project.id,
      metadata: { name: project.name, kind, via: "token", tokenId: auth.tokenId },
    },
  })

  return {
    ...project,
    link: kind === "canvas" ? `/canvas/${project.id}` : `/workflow/${project.id}`,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  }
}

// 重命名项目（与网页端 PATCH /api/projects/[id] 一致）；要求 edit 权限。
export async function updateTokenProject(
  auth: AccessTokenContext,
  projectId: string,
  input: { name: string },
) {
  if (!auth.scopes.includes("edit")) throw new ProjectAccessError(403, "缺少编辑权限，无法修改项目")
  const name = input.name.trim()
  if (!name) throw new ProjectAccessError(400, "项目名称不能为空")
  const project = await findAccessibleProject(projectId, auth.userId)
  if (!project) throw new ProjectAccessError(404, "项目不存在或无权访问")

  const updated = await prisma.project.update({
    where: { id: projectId },
    data: { name },
    select: { id: true, name: true, kind: true, organizationId: true, createdAt: true, updatedAt: true },
  })

  await prisma.auditLog.create({
    data: {
      organizationId: project.organizationId,
      actorId: auth.userId,
      action: "project.update",
      targetType: "Project",
      targetId: projectId,
      metadata: { name, via: "token", tokenId: auth.tokenId },
    },
  })

  return {
    ...updated,
    link: updated.kind === "canvas" ? `/canvas/${updated.id}` : `/workflow/${updated.id}`,
    createdAt: updated.createdAt.toISOString(),
    updatedAt: updated.updatedAt.toISOString(),
  }
}

// 软删除项目（与网页端 DELETE /api/projects/[id] 一致）；要求 delete 权限。
export async function deleteTokenProject(auth: AccessTokenContext, projectId: string) {
  if (!auth.scopes.includes("delete")) throw new ProjectAccessError(403, "缺少删除权限，无法删除项目")
  const project = await findAccessibleProject(projectId, auth.userId)
  if (!project) throw new ProjectAccessError(404, "项目不存在或无权访问")

  await prisma.project.update({
    where: { id: projectId },
    data: { deletedAt: new Date() },
  })

  await prisma.auditLog.create({
    data: {
      organizationId: project.organizationId,
      actorId: auth.userId,
      action: "project.delete",
      targetType: "Project",
      targetId: projectId,
      metadata: { via: "token", tokenId: auth.tokenId },
    },
  })

  return { ok: true, id: projectId }
}
