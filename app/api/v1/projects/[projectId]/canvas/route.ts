import { importAsset } from "@/lib/assets/import"
import { NODE_PORTS } from "@/lib/canvas/ports"
import { prisma } from "@/lib/db"
import { decryptSecret } from "@/lib/crypto/secret"
import { findAccessibleProject } from "@/lib/projects/access"
import { CommandError, commands, compileCommands } from "@/lib/canvas/commands"
import { submitBatch } from "@/lib/canvas/submit"
import type { Graph } from "@/lib/canvas/delta"

type Context = { params: Promise<{ projectId: string }> }

// 每次调用检查令牌、项目和当前成员身份，退出组织后授权立即失效。
async function external(request: Request, { params }: Context) {
  const { projectId } = await params
  let id: string
  try {
    const value = decryptSecret(request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1] ?? "")
    if (!value.startsWith("canvas:")) throw new Error()
    id = value.slice(7)
  } catch {
    return Response.json({ error: "项目令牌无效" }, { status: 401 })
  }
  const token = await prisma.canvasAccessToken.findUnique({ where: { id } })
  const project = token?.projectId === projectId ? await findAccessibleProject(projectId, token.userId) : null
  if (!token || !token.scopes.includes("read") || project?.kind !== "canvas") {
    return Response.json({ error: "项目未授权" }, { status: 403 })
  }
  const query = new URL(request.url).searchParams
  const resource = query.get("resource")
  // 素材与技巧按独立权限查询，不随图快照一起下发。
  if (resource === "assets") {
    const upload = request.method === "POST"
    if (!token.scopes.includes(upload ? "assets:upload" : "assets:read")) {
      return Response.json({ error: "缺少素材权限" }, { status: 403 })
    }
    if (upload) return importAsset(request, projectId, token.userId)
    return Response.json({ items: await prisma.asset.findMany({ where: { projectId, deletedAt: null },
      select: { id: true, kind: true, url: true, meta: true } }) })
  }
  if (resource === "skills") {
    if (!token.scopes.includes("skills:read")) return Response.json({ error: "缺少技巧权限" }, { status: 403 })
    const skillId = query.get("id")
    return Response.json({ items: await prisma.promptSkill.findMany({
      where: { organizationId: project.organizationId, deletedAt: null, ...(skillId ? { id: skillId } : {}) },
      select: { id: true, name: true, description: true, whenToUse: true, body: Boolean(skillId) },
    }) })
  }
  if (resource === "types") return Response.json({ ports: NODE_PORTS, create: ["text", "image", "video"] })
  const row = await prisma.canvas.findUnique({ where: { projectId } })
  const graph = (row?.graph ?? { nodes: [], edges: [] }) as unknown as Graph
  const version = row?.updatedAt.toISOString() ?? null
  if (request.method === "GET") {
    return Response.json({ projectId, userId: token.userId, scopes: token.scopes, version, graph })
  }
  const parsed = commands.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: "命令参数错误", issues: parsed.error.issues }, { status: 400 })
  const { commandId, baseVersion, operations } = parsed.data
  if (!token.scopes.includes("edit") || (operations.some(op => op.op === "delete_node") && !token.scopes.includes("delete"))) {
    return Response.json({ error: "缺少编辑或删除权限" }, { status: 403 })
  }
  const dryRun = new URL(request.url).searchParams.get("dryRun") === "true"
  const actorId = "token:" + id
  // 旧命令先查回执，避免在已经改变的画布上重新计算临时引用。
  if (!dryRun) {
    const saved = await prisma.canvasCommandReceipt.findUnique({ where: { projectId_commandId: { projectId, commandId } } })
    if (saved?.actorId === actorId) return Response.json({ commandId, version: saved.version, result: saved.result })
    if (saved) return Response.json({ error: "命令编号已占用" }, { status: 409 })
  }
  if (version !== baseVersion) return Response.json({ error: "请重新读取画布", code: "STALE_CONTENT", version }, { status: 409 })
  try {
    const assetIds = operations.flatMap(op => op.op === "create_node" && op.assetId ? [op.assetId] : [])
    if (assetIds.length && !token.scopes.includes("assets:read")) return Response.json({ error: "缺少素材读取权限" }, { status: 403 })
    const assets = assetIds.length ? await prisma.asset.findMany({
      where: { projectId, id: { in: assetIds }, deletedAt: null }, select: { id: true, kind: true, url: true },
    }) : []
    const { refs, nodes, edges } = compileCommands(graph, parsed.data, assets)
    const result = { refs, nodes: nodes.upsert.map(n => n.id), removed: nodes.remove,
      edges: edges.upsert.map(e => e.id), link: "/canvas/" + projectId }
    if (dryRun) return Response.json({ commandId, version, dryRun, result, nodes, edges })
    const saved = await submitBatch(projectId, actorId, { batchId: commandId, baseVersion, nodes, edges }, result)
    if (saved.status !== 200) return Response.json(saved.body, { status: saved.status })
    return Response.json({ commandId, version: saved.body.version, result: "result" in saved.body ? saved.body.result : result })
  } catch (error) {
    if (!(error instanceof CommandError)) throw error
    return Response.json({ error: error.message, operationIndex: error.operationIndex,
      code: "INVALID_OPERATION" }, { status: 422 })
  }
}

export { external as GET, external as POST }
