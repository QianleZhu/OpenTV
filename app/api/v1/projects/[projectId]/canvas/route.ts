import { importAsset } from "@/lib/assets/import"
import { NODE_PORTS } from "@/lib/canvas/ports"
import { prisma } from "@/lib/db"
import { decryptSecret } from "@/lib/crypto/secret"
import { findAccessibleProject } from "@/lib/projects/access"
import { CommandError, commands, compileCommands } from "@/lib/canvas/commands"
import { submitBatch } from "@/lib/canvas/submit"
import { listCanvasModels, validateCanvasGraph } from "@/lib/canvas/validate"
import { getStoryboard } from "@/lib/script/store"
import type { Graph } from "@/lib/canvas/delta"

type Context = { params: Promise<{ projectId: string }> }

const NODE_FIELDS: Record<string, string[]> = {
  text: ["title", "content"],
  image: ["title", "prompt", "model", "aspectRatio", "resolution"],
  video: ["title", "prompt", "model", "aspectRatio", "duration", "audio"],
}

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
    const assetId = query.get("id")
    if (assetId) {
      const asset = await prisma.asset.findFirst({
        where: { id: assetId, projectId, deletedAt: null },
        select: { id: true, kind: true, url: true, meta: true, createdAt: true },
      })
      return asset ? Response.json({ item: asset }) : Response.json({ error: "素材不存在" }, { status: 404 })
    }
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
  if (resource === "types") {
    return Response.json({ ports: NODE_PORTS, create: ["text", "image", "video"], fields: NODE_FIELDS })
  }
  if (resource === "models") return Response.json(listCanvasModels())
  if (resource === "storyboard") {
    const nodeId = query.get("nodeId")
    if (!nodeId) return Response.json({ error: "缺少 nodeId" }, { status: 400 })
    const record = await getStoryboard(projectId, nodeId)
    return record ? Response.json({ record }) : Response.json({ error: "分镜记录不存在" }, { status: 404 })
  }
  const row = await prisma.canvas.findUnique({ where: { projectId } })
  const graph = (row?.graph ?? { nodes: [], edges: [] }) as unknown as Graph
  const version = row?.updatedAt.toISOString() ?? null
  if (resource === "validate") return Response.json({ projectId, version, ...validateCanvasGraph(graph) })
  if (resource === "search") {
    const q = (query.get("q") ?? "").trim().toLowerCase()
    const type = query.get("type") || undefined
    const offset = Math.max(0, Number(query.get("offset") ?? 0) || 0)
    const filtered = graph.nodes.filter(n =>
      (!type || n.type === type) &&
      (!q || String(n.data.title ?? "").toLowerCase().includes(q) || n.id.toLowerCase().includes(q)))
    const page = filtered.slice(offset, offset + 30)
    return Response.json({
      projectId, version, total: filtered.length,
      nextOffset: offset + 30 < filtered.length ? offset + 30 : null,
      nodes: page.map(n => ({ id: n.id, type: n.type, title: n.data.title, position: n.position })),
    })
  }
  if (resource === "node") {
    const nodeId = query.get("id")
    const offset = Math.max(0, Number(query.get("offset") ?? 0) || 0)
    const node = graph.nodes.find(n => n.id === nodeId)
    if (!node) return Response.json({ error: "节点不存在" }, { status: 404 })
    const serialized = JSON.stringify(node)
    const end = offset + 4000
    return Response.json({
      projectId, version, node,
      content: serialized.slice(offset, end),
      hasMore: end < serialized.length,
      nextOffset: end < serialized.length ? end : null,
      edges: graph.edges.filter(e => e.source === node.id || e.target === node.id),
    })
  }
  if (request.method === "GET") {
    return Response.json({ projectId, link: "/canvas/" + projectId,
      userId: token.userId, scopes: token.scopes, version, graph })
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
  if (version !== baseVersion) {
    return Response.json({
      error: "请重新读取画布", code: "STALE_CONTENT", version,
      suggestion: "请先调用 canvas describe 或 nodes get 读取最新 version 和字段，再使用新 commandId 提交",
    }, { status: 409 })
  }
  try {
    const assetIds = operations.flatMap(op => op.op === "create_node" && op.assetId ? [op.assetId] : [])
    if (assetIds.length && !token.scopes.includes("assets:read")) return Response.json({ error: "缺少素材读取权限" }, { status: 403 })
    const assets = assetIds.length ? await prisma.asset.findMany({
      where: { projectId, id: { in: assetIds }, deletedAt: null }, select: { id: true, kind: true, url: true },
    }) : []
    const { refs, skipped, nodes, edges } = compileCommands(graph, parsed.data, assets)
    const result = { refs, skipped, nodes: nodes.upsert.map(n => n.id), removed: nodes.remove,
      edges: edges.upsert.map(e => e.id), link: "/canvas/" + projectId }
    if (dryRun) return Response.json({ commandId, version, dryRun, result, nodes, edges })
    const saved = await submitBatch(projectId, actorId, { batchId: commandId, baseVersion, nodes, edges }, result)
    if (saved.status !== 200) return Response.json(saved.body, { status: saved.status })
    return Response.json({ commandId, version: saved.body.version, result: "result" in saved.body ? saved.body.result : result })
  } catch (error) {
    if (!(error instanceof CommandError)) throw error
    const latestNode = error.targetId ? graph.nodes.find(n => n.id === error.targetId) : undefined
    return Response.json({
      error: error.message, operationIndex: error.operationIndex,
      target: error.targetId, field: error.field,
      latest: error.field && latestNode ? latestNode.data[error.field] : undefined,
      code: error.field ? "STALE_CONTENT" : "INVALID_OPERATION",
      suggestion: error.field ? "请重读目标节点最新字段后重新构造命令" : "请修正对应 operationIndex 的参数或引用后重试",
    }, { status: error.field ? 409 : 422 })
  }
}

export { external as GET, external as POST }
