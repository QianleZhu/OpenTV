import { McpServer, ResourceTemplate, type ToolCallback } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import { resolveActiveOrganization } from "@/lib/active-org"
import { deleteAsset } from "@/lib/assets/store"
import { prisma } from "@/lib/db"
import { addAsset, deleteAsset as deleteStoryboardAsset, getStoryboard, patchAsset, patchShot } from "@/lib/script/store"
import { PROJECT_KINDS } from "@/lib/projects"
import { createPromptSkill, deletePromptSkill, updatePromptSkill } from "@/lib/skills/store"
import { resolveCanvasProject, type AccessTokenContext, type CanvasTokenContext } from "./access-token"
import {
  ProjectAccessError,
  createTokenProject,
  deleteTokenProject,
  getTokenProject,
  listTokenProjects,
  updateTokenProject,
} from "./token-projects"
import { CommandError, commands, compileCommands } from "./commands"
import type { Graph } from "./delta"
import { NODE_PORTS } from "./ports"
import { submitBatch } from "./submit"
import { listCanvasModels, validateCanvasGraph } from "./validate"

const NODE_FIELDS: Record<string, string[]> = {
  text: ["title", "content"],
  image: ["title", "prompt", "model", "aspectRatio", "resolution"],
  video: ["title", "prompt", "model", "aspectRatio", "duration", "audio"],
}

// 远端 MCP 暴露项目管理、画布/节点/连线/分镜/素材/技巧全套增删改查工具；读取用户本机文件的 asset_import 保留在本地 stdio 版。
export const REMOTE_MCP_TOOLS = [
  "project_list",
  "project_get",
  "project_create",
  "project_update",
  "project_delete",
  "canvas_describe",
  "canvas_search",
  "canvas_get_types",
  "canvas_get_nodes",
  "canvas_get_edges",
  "canvas_validate",
  "canvas_layout",
  "canvas_apply",
  "node_create",
  "node_update",
  "node_move",
  "node_delete",
  "node_get_tools",
  "node_call",
  "edge_connect",
  "edge_delete",
  "storyboard_get",
  "storyboard_update_shot",
  "storyboard_add_asset",
  "storyboard_update_asset",
  "storyboard_delete_asset",
  "asset_list",
  "asset_get",
  "asset_attach",
  "asset_delete",
  "skill_list",
  "skill_read",
  "skill_create",
  "skill_update",
  "skill_delete",
  "model_list",
] as const

// 只读资源与提示词模板同样是无状态的，可直接挂在现有 POST /api/mcp 上。
// 资源订阅、SSE 推送与有状态会话（Mcp-Session-Id）需要跨进程会话和长连接基础设施，暂不启用。
export const REMOTE_MCP_RESOURCES = [
  "canvas_types",
  "models",
  "project_canvas",
] as const

export const REMOTE_MCP_PROMPTS = [
  "canvas_review",
  "canvas_plan_shots",
] as const

export class McpToolError extends Error {
  constructor(readonly status: number, readonly payload: Record<string, unknown>) {
    super(String(payload.error ?? "工具调用失败"))
  }
}

function stripHtml(html: unknown) {
  return String(html ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>\s*<p>/gi, "\n").replace(/<[^>]+>/g, "")
}

async function readCanvas(projectId: string) {
  const row = await prisma.canvas.findUnique({ where: { projectId } })
  const graph = (row?.graph ?? { nodes: [], edges: [] }) as unknown as Graph
  const version = row?.updatedAt.toISOString() ?? null
  return { graph, version }
}

// 与 /api/v1/projects/[projectId]/canvas 共用同一套权限、回执、乐观锁、合并与 SSE 通知逻辑。
async function applyBatch(ctx: CanvasTokenContext, raw: unknown, dryRun = false) {
  const parsed = commands.safeParse(raw)
  if (!parsed.success) {
    throw new McpToolError(400, { error: "命令参数错误", issues: parsed.error.issues })
  }
  const { commandId, baseVersion, operations } = parsed.data
  if (
    !ctx.scopes.includes("edit") ||
    (operations.some(op => op.op === "delete_node") && !ctx.scopes.includes("delete"))
  ) {
    throw new McpToolError(403, { error: "缺少编辑或删除权限" })
  }
  const actorId = "token:" + ctx.tokenId
  if (!dryRun) {
    const saved = await prisma.canvasCommandReceipt.findUnique({
      where: { projectId_commandId: { projectId: ctx.projectId, commandId } },
    })
    if (saved?.actorId === actorId) {
      return { commandId, version: saved.version.toISOString(), result: saved.result }
    }
    if (saved) throw new McpToolError(409, { error: "命令编号已占用" })
  }
  const { graph, version } = await readCanvas(ctx.projectId)
  if (version !== baseVersion) {
    throw new McpToolError(409, {
      error: "请重新读取画布",
      code: "STALE_CONTENT",
      version,
      suggestion: "请先调用 canvas_describe 或 canvas_get_nodes 读取最新 version 和字段，再使用新 commandId 提交",
    })
  }
  try {
    const assetIds = operations.flatMap(op => op.op === "create_node" && op.assetId ? [op.assetId] : [])
    if (assetIds.length && !ctx.scopes.includes("assets:read")) {
      throw new McpToolError(403, { error: "缺少素材读取权限" })
    }
    const assets = assetIds.length
      ? await prisma.asset.findMany({
          where: { projectId: ctx.projectId, id: { in: assetIds }, deletedAt: null },
          select: { id: true, kind: true, url: true },
        })
      : []
    const { refs, skipped, nodes, edges } = compileCommands(graph, parsed.data, assets)
    const result = {
      refs,
      skipped,
      nodes: nodes.upsert.map(n => n.id),
      removed: nodes.remove,
      edges: edges.upsert.map(e => e.id),
      link: "/canvas/" + ctx.projectId,
    }
    if (dryRun) return { commandId, version, dryRun, result, nodes, edges }
    const saved = await submitBatch(ctx.projectId, actorId, { batchId: commandId, baseVersion, nodes, edges }, result)
    if (saved.status !== 200) {
      throw new McpToolError(saved.status, saved.body as Record<string, unknown>)
    }
    return {
      commandId,
      version: saved.body.version,
      result: "result" in saved.body ? saved.body.result : result,
    }
  } catch (error) {
    if (error instanceof McpToolError) throw error
    if (!(error instanceof CommandError)) throw error
    const latestNode = error.targetId ? graph.nodes.find(n => n.id === error.targetId) : undefined
    throw new McpToolError(error.field ? 409 : 422, {
      error: error.message,
      operationIndex: error.operationIndex,
      target: error.targetId,
      field: error.field,
      latest: error.field && latestNode ? latestNode.data[error.field] : undefined,
      code: error.field ? "STALE_CONTENT" : "INVALID_OPERATION",
      suggestion: error.field ? "请重读目标节点最新字段后重新构造命令" : "请修正对应 operationIndex 的参数或引用后重试",
    })
  }
}

async function callNodeServer(
  ctx: CanvasTokenContext,
  nodeId: string,
  name?: string,
  args: Record<string, unknown> = {},
  dryRun = false,
) {
  const { graph, version } = await readCanvas(ctx.projectId)
  const node = graph.nodes.find(n => n.id === nodeId)
  if (!node) throw new McpToolError(404, { error: "未找到节点" })
  const editable = ctx.scopes.includes("edit") && !node.data?.scriptNodeId && !node.parentId && !node.data?.uploaded
  const tools = ["getConfig"]
  if (node.type === "text") {
    tools.push("getContent", "getText", ...(editable ? ["setContent", "setText", "appendContent", "replaceText"] : []))
  } else if (node.type === "image" || node.type === "video") {
    tools.push("getPrompt", "getReferences", "getOutput", ...(editable ? ["setPrompt", "setConfig"] : []))
  } else if (node.type === "script") {
    tools.push("getStory", "listShots", "getShot", "listAssets")
  } else if (node.type === "videoScript") {
    tools.push("getContent", "getOutput")
  } else if (node.type === "audio" || node.type === "composition") {
    tools.push("getOutput")
  }
  if (!name) return { id: nodeId, type: node.type, version, tools }
  if (!tools.includes(name)) throw new McpToolError(403, { error: "节点未开放此函数" })
  if (name === "getConfig") return { id: nodeId, version, fields: node.data }
  if (name === "getText" || name === "getContent") {
    const raw = String(node.data?.content ?? "")
    return { id: nodeId, version, content: raw, text: stripHtml(raw) }
  }
  if (name === "getPrompt") return { id: nodeId, version, prompt: node.data?.prompt ?? "" }
  if (name === "getReferences") {
    const references = graph.edges
      .filter(e => e.target === nodeId)
      .map(e => {
        const source = graph.nodes.find(n => n.id === e.source)
        return {
          edgeId: e.id,
          nodeId: e.source,
          type: source?.type,
          title: source?.data?.title,
          url: source?.data?.url ?? null,
        }
      })
    return { id: nodeId, version, seedUrl: node.data?.seedUrl ?? null, references }
  }
  if (name === "getOutput") {
    return { id: nodeId, version, url: node.data?.url ?? null, mediaType: node.data?.mediaType ?? null }
  }
  if (["getStory", "listShots", "getShot", "listAssets"].includes(name)) {
    const record = await getStoryboard(ctx.projectId, nodeId)
    if (!record) throw new McpToolError(404, { error: "分镜记录不存在" })
    if (name === "getStory") {
      return { id: nodeId, version: record.updatedAt ?? version, story: record.story, stage: record.stage, status: record.status }
    }
    if (name === "listShots") return { id: nodeId, version: record.updatedAt ?? version, shots: record.shots }
    if (name === "listAssets") return { id: nodeId, version: record.updatedAt ?? version, assets: record.assets }
    const shot = (record.shots ?? []).find(s => s.id === args.shotId)
    if (!shot) throw new McpToolError(404, { error: "未找到分镜" })
    return { id: nodeId, version: record.updatedAt ?? version, shot }
  }
  if (!args.commandId || !args.baseVersion || !args.expected) {
    throw new McpToolError(400, { error: "写入需要 commandId、baseVersion 和 expected 原值" })
  }
  let fields: unknown
  if (name === "setText" || name === "setContent") {
    fields = { content: args.content }
  } else if (name === "appendContent") {
    const baseText = stripHtml(node.data?.content ?? "")
    fields = { content: baseText ? baseText + "\n" + String(args.content ?? "") : String(args.content ?? "") }
  } else if (name === "replaceText") {
    const baseText = stripHtml(node.data?.content ?? "")
    if (!args.find || !baseText.includes(String(args.find))) {
      throw new McpToolError(422, { error: "未找到待替换文本" })
    }
    fields = { content: baseText.replace(String(args.find), String(args.replace ?? "")) }
  } else if (name === "setPrompt") {
    fields = { prompt: args.prompt }
  } else {
    fields = args.fields
  }
  return applyBatch(ctx, {
    commandId: args.commandId,
    baseVersion: args.baseVersion,
    operations: [{ op: "update_node", id: nodeId, fields, expected: args.expected }],
  }, dryRun)
}

function assertScope(ctx: CanvasTokenContext, scope: string, message: string) {
  if (!ctx.scopes.includes(scope)) throw new McpToolError(403, { error: message })
}

// 为每次远程 MCP HTTP 请求构建绑定的 McpServer（基于用户级令牌，跨项目实时鉴权）。
export function createCanvasMcpServer(auth: AccessTokenContext) {
  const server = new McpServer({ name: "opentv-canvas", version: "1.0.0" })
  const id = z.string().min(1)
  const optionalProject = z.string().min(1).optional()
  const record = z.record(z.string(), z.unknown())

  async function withProject(requestedProjectId: string | undefined, fn: (ctx: CanvasTokenContext) => Promise<unknown>) {
    const resolved = await resolveCanvasProject(auth, requestedProjectId)
    if (!resolved.ok) {
      const payload = (await resolved.response.json().catch(() => ({ error: "无权访问项目" }))) as Record<string, unknown>
      throw new McpToolError(resolved.response.status, payload)
    }
    return fn(resolved.ctx)
  }

  type ToolHints = { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean }
  const READ: ToolHints = { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
  const CREATE: ToolHints = { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
  const UPDATE: ToolHints = { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
  const DELETE: ToolHints = { readOnlyHint: false, destructiveHint: true, idempotentHint: true }

  async function resolveOrgId(projectId?: string, organizationId?: string): Promise<string> {
    if (projectId) {
      return (await withProject(projectId, async ctx => ctx.organizationId)) as string
    }
    if (organizationId) {
      const member = await prisma.member.findFirst({
        where: { userId: auth.userId, organizationId, deletedAt: null, organization: { deletedAt: null } },
        select: { organizationId: true },
      })
      if (!member) throw new McpToolError(403, { error: "无权访问该工作区" })
      return member.organizationId
    }
    const active = await resolveActiveOrganization({ userId: auth.userId }, prisma)
    if (!active) throw new McpToolError(403, { error: "没有可用的工作区" })
    return active
  }

  function assertAuthScope(scope: string, message: string) {
    if (!auth.scopes.includes(scope)) throw new McpToolError(403, { error: message })
  }

  // 单条画布增删改查快捷工具：省略 baseVersion 时自动读取最新版本，省略 commandId 时自动生成。
  async function runSingleOp(
    ctx: CanvasTokenContext,
    operation: Record<string, unknown>,
    opts: { commandId?: string; baseVersion?: string | null; dryRun?: boolean },
  ) {
    const baseVersion = opts.baseVersion !== undefined ? opts.baseVersion : (await readCanvas(ctx.projectId)).version
    const commandId = opts.commandId ?? ("mcp-" + crypto.randomUUID())
    return applyBatch(ctx, { commandId, baseVersion, operations: [operation] }, opts.dryRun)
  }

  // 统一把业务冲突和权限错误转成 MCP isError 载荷，方便模型重读并重新规划。
  function tool<T extends z.ZodRawShape>(
    name: string,
    description: string,
    inputSchema: T,
    run: (args: z.infer<z.ZodObject<T>>) => Promise<unknown>,
    annotations?: ToolHints,
  ) {
    const schema = z.object(inputSchema)
    const cb: ToolCallback = async (args: unknown) => {
      try {
        const result = await run(schema.parse(args ?? {}))
        return { content: [{ type: "text" as const, text: JSON.stringify(result) }] }
      } catch (error) {
        const payload = error instanceof McpToolError
          ? error.payload
          : error instanceof ProjectAccessError
            ? { error: error.message }
            : { error: error instanceof Error ? error.message : "工具执行失败" }
        return { isError: true, content: [{ type: "text" as const, text: JSON.stringify(payload) }] }
      }
    }
    server.registerTool(
      name,
      {
        description,
        ...(Object.keys(inputSchema).length > 0 ? { inputSchema } : {}),
        ...(annotations ? { annotations } : {}),
      },
      cb as ToolCallback<T>,
    )
  }

  // ── 项目管理（增删改查齐全）──
  tool("project_list", "列出当前用户有权访问的项目（可按 kind 过滤）", {
    kind: z.enum(PROJECT_KINDS).optional(),
  }, async ({ kind }) => ({
    userId: auth.userId,
    items: await listTokenProjects(auth, kind),
  }), READ)

  tool("project_get", "查看指定项目的详情与画布统计", {
    projectId: id,
  }, ({ projectId }) => getTokenProject(auth, projectId), READ)

  tool("project_create", "创建新项目（默认画布项目，需 edit 权限）", {
    name: z.string().trim().min(1).max(60).optional(),
    kind: z.enum(PROJECT_KINDS).optional(),
    organizationId: z.string().min(1).optional(),
  }, input => createTokenProject(auth, input), CREATE)

  tool("project_update", "修改项目名称（需 edit 权限）", {
    projectId: id,
    name: z.string().trim().min(1).max(60),
  }, ({ projectId, name }) => updateTokenProject(auth, projectId, { name }), UPDATE)

  tool("project_delete", "软删除指定项目（需 delete 权限）", {
    projectId: id,
  }, ({ projectId }) => deleteTokenProject(auth, projectId), DELETE)

  // ── 画布读写（用户级令牌通过 projectId 参数指定目标项目）──
  tool("canvas_describe", "读取画布版本、链接和节点摘要", {
    projectId: optionalProject,
  }, ({ projectId }) => withProject(projectId, async ctx => {
    const { graph, version } = await readCanvas(ctx.projectId)
    return {
      projectId: ctx.projectId,
      link: "/canvas/" + ctx.projectId,
      version,
      nodes: graph.nodes.map(n => ({ id: n.id, type: n.type, title: n.data.title })),
    }
  }), READ)

  tool("canvas_search", "按标题或类型分页搜索节点", {
    projectId: optionalProject,
    query: z.string().optional(),
    type: z.string().optional(),
    offset: z.number().int().nonnegative().optional(),
  }, ({ projectId, query, type, offset = 0 }) => withProject(projectId, async ctx => {
    const { graph, version } = await readCanvas(ctx.projectId)
    const q = (query ?? "").trim().toLowerCase()
    const filtered = graph.nodes.filter(n =>
      (!type || n.type === type) &&
      (!q || String(n.data.title ?? "").toLowerCase().includes(q) || n.id.toLowerCase().includes(q)),
    )
    const page = filtered.slice(offset, offset + 30)
    return {
      projectId: ctx.projectId,
      version,
      total: filtered.length,
      nextOffset: offset + 30 < filtered.length ? offset + 30 : null,
      nodes: page.map(n => ({ id: n.id, type: n.type, title: n.data.title, position: n.position })),
    }
  }), READ)

  tool("canvas_get_types", "读取节点类型、端口和可编辑字段规则", {}, async () => ({
    ports: NODE_PORTS,
    create: ["text", "image", "video"],
    fields: NODE_FIELDS,
  }), READ)

  tool("canvas_get_nodes", "按 ID 读取节点详情，单节点长文本支持 offset 分页", {
    projectId: optionalProject,
    ids: z.array(id).min(1),
    offset: z.number().int().nonnegative().optional(),
  }, ({ projectId, ids, offset }) => withProject(projectId, async ctx => {
    const { graph, version } = await readCanvas(ctx.projectId)
    if (ids.length === 1 && offset !== undefined) {
      const node = graph.nodes.find(n => n.id === ids[0])
      if (!node) throw new McpToolError(404, { error: "节点不存在" })
      const serialized = JSON.stringify(node)
      const end = offset + 4000
      return {
        projectId: ctx.projectId,
        version,
        node,
        content: serialized.slice(offset, end),
        hasMore: end < serialized.length,
        nextOffset: end < serialized.length ? end : null,
        edges: graph.edges.filter(e => e.source === node.id || e.target === node.id),
      }
    }
    return { projectId: ctx.projectId, version, nodes: graph.nodes.filter(n => ids.includes(n.id)) }
  }), READ)

  tool("canvas_get_edges", "读取连线，可按节点过滤上下游", {
    projectId: optionalProject,
    nodeId: id.optional(),
  }, ({ projectId, nodeId }) => withProject(projectId, async ctx => {
    const { graph, version } = await readCanvas(ctx.projectId)
    const edges = nodeId ? graph.edges.filter(e => e.source === nodeId || e.target === nodeId) : graph.edges
    return { projectId: ctx.projectId, version, edges }
  }), READ)

  tool("canvas_validate", "校验连线端口、模型约束与引用写法", {
    projectId: optionalProject,
  }, ({ projectId }) => withProject(projectId, async ctx => {
    const { graph, version } = await readCanvas(ctx.projectId)
    return { projectId: ctx.projectId, version, ...validateCanvasGraph(graph) }
  }), READ)

  tool("canvas_layout", "排列指定节点，可传 skipIds 跳过人工移动节点", {
    projectId: optionalProject,
    commandId: id,
    baseVersion: id.nullable(),
    nodes: z.array(id).min(1),
    direction: z.enum(["LR", "TB"]).default("LR"),
    skipIds: z.array(id).optional(),
    dryRun: z.boolean().optional(),
  }, ({ projectId, commandId, baseVersion, nodes, direction, skipIds, dryRun }) =>
    withProject(projectId, ctx => applyBatch(ctx, {
      commandId,
      baseVersion,
      operations: [{ op: "layout", nodes, direction, ...(skipIds ? { skipIds } : {}) }],
    }, dryRun)),
  UPDATE)

  tool("canvas_apply", "批量创建、修改、移动、连线、删连线、删除节点或布局，支持 dryRun", {
    projectId: optionalProject,
    commandId: id,
    baseVersion: id.nullable(),
    operations: z.array(record),
    dryRun: z.boolean().optional(),
  }, ({ projectId, dryRun, ...batch }) => withProject(projectId, ctx => applyBatch(ctx, batch, dryRun)), {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
  })

  tool("node_get_tools", "查询节点允许调用的函数", {
    projectId: optionalProject,
    id,
  }, ({ projectId, id: nodeId }) => withProject(projectId, ctx => callNodeServer(ctx, nodeId)), READ)

  tool("node_call", "调用节点函数，写入需 commandId、baseVersion 和 expected", {
    projectId: optionalProject,
    id,
    name: id,
    args: record.optional(),
    dryRun: z.boolean().optional(),
  }, ({ projectId, id: nodeId, name, args, dryRun }) =>
    withProject(projectId, ctx => callNodeServer(ctx, nodeId, name, args, dryRun)),
  { readOnlyHint: false, destructiveHint: false, idempotentHint: false })

  // ── 节点与连线快捷增删改查（自动补齐 commandId/baseVersion，仍走同一套校验与回执）──
  const nodeFieldsSchema = z.object({
    title: z.string().optional(),
    prompt: z.string().optional(),
    content: z.string().optional(),
    model: id.optional(),
    duration: z.number().int().optional(),
    aspectRatio: id.optional(),
    resolution: id.optional(),
    audio: z.boolean().optional(),
  })

  tool("node_create", "在画布上创建独立 text / image / video 节点（需 edit 权限）", {
    projectId: optionalProject,
    type: z.enum(["text", "image", "video"]),
    fields: nodeFieldsSchema.optional(),
    assetId: id.optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    ref: id.optional(),
    commandId: id.optional(),
    baseVersion: id.nullable().optional(),
    dryRun: z.boolean().optional(),
  }, ({ projectId, type, fields, assetId, x, y, ref, commandId, baseVersion, dryRun }) =>
    withProject(projectId, ctx => runSingleOp(ctx, {
      op: "create_node",
      ref: ref ?? "node",
      type,
      fields: fields ?? {},
      ...(assetId ? { assetId } : {}),
      ...(x !== undefined && y !== undefined ? { position: { x, y } } : {}),
    }, { commandId, baseVersion, dryRun })),
  CREATE)

  tool("node_update", "修改独立节点的创作字段（需 edit 权限，可选 expected 防覆盖）", {
    projectId: optionalProject,
    id,
    fields: nodeFieldsSchema,
    expected: record.optional(),
    commandId: id.optional(),
    baseVersion: id.nullable().optional(),
    dryRun: z.boolean().optional(),
  }, ({ projectId, id: nodeId, fields, expected, commandId, baseVersion, dryRun }) =>
    withProject(projectId, ctx => runSingleOp(ctx, {
      op: "update_node",
      id: nodeId,
      fields,
      ...(expected ? { expected } : {}),
    }, { commandId, baseVersion, dryRun })),
  UPDATE)

  tool("node_move", "移动独立节点到指定坐标（需 edit 权限）", {
    projectId: optionalProject,
    id,
    x: z.number(),
    y: z.number(),
    commandId: id.optional(),
    baseVersion: id.nullable().optional(),
    dryRun: z.boolean().optional(),
  }, ({ projectId, id: nodeId, x, y, commandId, baseVersion, dryRun }) =>
    withProject(projectId, ctx => runSingleOp(ctx, {
      op: "move_node",
      id: nodeId,
      position: { x, y },
    }, { commandId, baseVersion, dryRun })),
  UPDATE)

  tool("node_delete", "删除独立节点及其关联连线（需 delete 权限）", {
    projectId: optionalProject,
    id,
    commandId: id.optional(),
    baseVersion: id.nullable().optional(),
    dryRun: z.boolean().optional(),
  }, ({ projectId, id: nodeId, commandId, baseVersion, dryRun }) =>
    withProject(projectId, ctx => runSingleOp(ctx, {
      op: "delete_node",
      id: nodeId,
    }, { commandId, baseVersion, dryRun })),
  DELETE)

  tool("edge_connect", "连接两个节点（需 edit 权限）", {
    projectId: optionalProject,
    source: id,
    target: id,
    commandId: id.optional(),
    baseVersion: id.nullable().optional(),
    dryRun: z.boolean().optional(),
  }, ({ projectId, source, target, commandId, baseVersion, dryRun }) =>
    withProject(projectId, ctx => runSingleOp(ctx, {
      op: "connect",
      source,
      target,
    }, { commandId, baseVersion, dryRun })),
  CREATE)

  tool("edge_delete", "删除一条连线，按 edge id 或 source + target 定位（需 edit 权限）", {
    projectId: optionalProject,
    id: id.optional(),
    source: id.optional(),
    target: id.optional(),
    commandId: id.optional(),
    baseVersion: id.nullable().optional(),
    dryRun: z.boolean().optional(),
  }, ({ projectId, id: edgeId, source, target, commandId, baseVersion, dryRun }) =>
    withProject(projectId, ctx => runSingleOp(ctx, {
      op: "disconnect",
      ...(edgeId ? { id: edgeId } : {}),
      ...(source ? { source } : {}),
      ...(target ? { target } : {}),
    }, { commandId, baseVersion, dryRun })),
  DELETE)

  // ── 分镜记录增删改查（脚本节点的 story / shots / assets）──
  tool("storyboard_get", "读取脚本节点的完整分镜记录（story / shots / assets）", {
    projectId: optionalProject,
    scriptNodeId: id,
  }, ({ projectId, scriptNodeId }) => withProject(projectId, async ctx => {
    const rec = await getStoryboard(ctx.projectId, scriptNodeId)
    if (!rec) throw new McpToolError(404, { error: "分镜记录不存在" })
    return rec
  }), READ)

  tool("storyboard_update_shot", "更新单个分镜字段（如 sceneId / scene / imagePrompt / videoPrompt / duration / characters）", {
    projectId: optionalProject,
    scriptNodeId: id,
    shotId: id,
    patch: record,
  }, ({ projectId, scriptNodeId, shotId, patch }) => withProject(projectId, async ctx => {
    assertScope(ctx, "edit", "缺少编辑权限，无法修改分镜")
    await patchShot(ctx.projectId, scriptNodeId, shotId, patch)
    return { ok: true, scriptNodeId, shotId }
  }), UPDATE)

  tool("storyboard_add_asset", "向分镜脚本新增资产（人物 / 场景 / 道具，需 edit 权限）", {
    projectId: optionalProject,
    scriptNodeId: id,
    asset: z.object({
      id: id.optional(),
      kind: z.enum(["character", "scene", "prop"]),
      name: z.string().trim().min(1),
      description: z.string().optional(),
      imagePrompt: z.string().optional(),
      imageUrl: z.string().optional(),
    }),
  }, ({ projectId, scriptNodeId, asset }) => withProject(projectId, async ctx => {
    assertScope(ctx, "edit", "缺少编辑权限，无法新增分镜资产")
    const entry = { ...asset, id: asset.id ?? crypto.randomUUID() }
    await addAsset(ctx.projectId, scriptNodeId, entry)
    return { ok: true, scriptNodeId, asset: entry }
  }), CREATE)

  tool("storyboard_update_asset", "更新分镜资产字段（名称/描述/造型 appearances/sceneAppearances 等，需 edit 权限）", {
    projectId: optionalProject,
    scriptNodeId: id,
    assetId: id,
    patch: record,
  }, ({ projectId, scriptNodeId, assetId, patch }) => withProject(projectId, async ctx => {
    assertScope(ctx, "edit", "缺少编辑权限，无法修改分镜资产")
    const assets = await patchAsset(ctx.projectId, scriptNodeId, assetId, patch)
    return { ok: true, scriptNodeId, assetId, count: assets.length }
  }), UPDATE)

  tool("storyboard_delete_asset", "删除分镜资产（需 delete 权限）", {
    projectId: optionalProject,
    scriptNodeId: id,
    assetId: id,
  }, ({ projectId, scriptNodeId, assetId }) => withProject(projectId, async ctx => {
    assertScope(ctx, "delete", "缺少删除权限，无法删除分镜资产")
    await deleteStoryboardAsset(ctx.projectId, scriptNodeId, assetId)
    return { ok: true, scriptNodeId, assetId }
  }), DELETE)

  tool("asset_list", "列出项目素材库资产", {
    projectId: optionalProject,
  }, ({ projectId }) => withProject(projectId, async ctx => {
    assertScope(ctx, "assets:read", "缺少素材权限")
    return {
      projectId: ctx.projectId,
      items: await prisma.asset.findMany({
        where: { projectId: ctx.projectId, deletedAt: null },
        select: { id: true, kind: true, url: true, meta: true },
      }),
    }
  }), READ)

  tool("asset_get", "读取单个素材详情", {
    projectId: optionalProject,
    id,
  }, ({ projectId, id: assetId }) => withProject(projectId, async ctx => {
    assertScope(ctx, "assets:read", "缺少素材权限")
    const asset = await prisma.asset.findFirst({
      where: { id: assetId, projectId: ctx.projectId, deletedAt: null },
      select: { id: true, kind: true, url: true, meta: true, createdAt: true },
    })
    if (!asset) throw new McpToolError(404, { error: "素材不存在" })
    return { item: asset }
  }), READ)

  tool("asset_attach", "将已有项目素材以节点形式放到画布上", {
    projectId: optionalProject,
    commandId: id.optional(),
    baseVersion: id.nullable().optional(),
    assetId: id,
    type: z.enum(["image", "video"]),
    title: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    dryRun: z.boolean().optional(),
  }, ({ projectId, commandId, baseVersion, assetId, type, title, x, y, dryRun }) =>
    withProject(projectId, ctx => runSingleOp(ctx, {
      op: "create_node",
      ref: "asset",
      assetId,
      type,
      fields: title ? { title } : {},
      ...(x !== undefined && y !== undefined ? { position: { x, y } } : {}),
    }, { commandId, baseVersion, dryRun })),
  CREATE)

  tool("asset_delete", "软删除项目素材库中的指定素材（需 delete 与 assets:read 权限）", {
    projectId: optionalProject,
    id,
  }, ({ projectId, id: assetId }) => withProject(projectId, async ctx => {
    assertScope(ctx, "assets:read", "缺少素材权限")
    assertScope(ctx, "delete", "缺少删除权限，无法删除素材")
    const removed = await deleteAsset({ projectId: ctx.projectId, id: assetId }, prisma, new Date())
    if (!removed) throw new McpToolError(404, { error: "素材不存在" })
    return { ok: true, id: removed.id }
  }), DELETE)

  tool("skill_list", "列出当前组织技巧库目录", {
    projectId: optionalProject,
    organizationId: id.optional(),
  }, async ({ projectId, organizationId }) => {
    assertAuthScope("skills:read", "缺少技巧权限")
    const orgId = await resolveOrgId(projectId, organizationId)
    return {
      organizationId: orgId,
      items: await prisma.promptSkill.findMany({
        where: { organizationId: orgId, deletedAt: null },
        select: { id: true, name: true, description: true, whenToUse: true, category: true },
      }),
    }
  }, READ)

  tool("skill_read", "按技巧 ID 读取全文", {
    projectId: optionalProject,
    organizationId: id.optional(),
    id,
  }, async ({ projectId, organizationId, id: skillId }) => {
    assertAuthScope("skills:read", "缺少技巧权限")
    const orgId = await resolveOrgId(projectId, organizationId)
    return {
      items: await prisma.promptSkill.findMany({
        where: { organizationId: orgId, deletedAt: null, id: skillId },
        select: { id: true, name: true, description: true, whenToUse: true, category: true, body: true },
      }),
    }
  }, READ)

  tool("skill_create", "新建组织级提示词技巧（需 edit 与 skills:read 权限）", {
    projectId: optionalProject,
    organizationId: id.optional(),
    name: z.string().trim().min(1).max(80),
    body: z.string().min(1),
    description: z.string().optional(),
    whenToUse: z.string().optional(),
    category: z.string().optional(),
  }, async ({ projectId, organizationId, name, body, description, whenToUse, category }) => {
    assertAuthScope("skills:read", "缺少技巧权限")
    assertAuthScope("edit", "缺少编辑权限，无法创建技巧")
    const orgId = await resolveOrgId(projectId, organizationId)
    const created = await createPromptSkill(
      { organizationId: orgId, createdById: auth.userId, name, body, description, whenToUse, category },
      prisma,
    )
    return { ok: true, id: created.id, organizationId: orgId }
  }, CREATE)

  tool("skill_update", "更新组织级提示词技巧（需 edit 与 skills:read 权限）", {
    projectId: optionalProject,
    organizationId: id.optional(),
    id,
    name: z.string().trim().min(1).max(80).optional(),
    body: z.string().min(1).optional(),
    description: z.string().optional(),
    whenToUse: z.string().optional(),
    category: z.string().optional(),
  }, async ({ projectId, organizationId, id: skillId, ...patch }) => {
    assertAuthScope("skills:read", "缺少技巧权限")
    assertAuthScope("edit", "缺少编辑权限，无法修改技巧")
    const orgId = await resolveOrgId(projectId, organizationId)
    const updated = await updatePromptSkill({ organizationId: orgId, id: skillId, patch }, prisma)
    if (!updated) throw new McpToolError(404, { error: "技巧不存在" })
    return { ok: true, id: updated.id }
  }, UPDATE)

  tool("skill_delete", "软删除组织级提示词技巧（需 delete 与 skills:read 权限）", {
    projectId: optionalProject,
    organizationId: id.optional(),
    id,
  }, async ({ projectId, organizationId, id: skillId }) => {
    assertAuthScope("skills:read", "缺少技巧权限")
    assertAuthScope("delete", "缺少删除权限，无法删除技巧")
    const orgId = await resolveOrgId(projectId, organizationId)
    const removed = await deletePromptSkill({ organizationId: orgId, id: skillId }, prisma, new Date())
    if (!removed) throw new McpToolError(404, { error: "技巧不存在" })
    return { ok: true, id: removed.id }
  }, DELETE)

  tool("model_list", "查询当前可用图片/视频/对话模型及约束", {}, async () => listCanvasModels(), READ)

  // ── 只读资源（Resources）：适合静态规则与按 URI 挂载的上下文，无副作用 ──
  server.registerResource(
    "canvas_types",
    "opentv://schema/canvas-types",
    {
      title: "画布节点类型与端口规则",
      description: "节点类型、端口连接规则和可编辑字段定义",
      mimeType: "application/json",
    },
    async uri => ({
      contents: [{
        uri: uri.href,
        mimeType: "application/json",
        text: JSON.stringify({ ports: NODE_PORTS, create: ["text", "image", "video"], fields: NODE_FIELDS }),
      }],
    }),
  )

  server.registerResource(
    "models",
    "opentv://catalog/models",
    {
      title: "可用模型目录",
      description: "当前可用图片/视频/对话模型及其参数约束",
      mimeType: "application/json",
    },
    async uri => ({
      contents: [{
        uri: uri.href,
        mimeType: "application/json",
        text: JSON.stringify(listCanvasModels()),
      }],
    }),
  )

  server.registerResource(
    "project_canvas",
    new ResourceTemplate("opentv://projects/{projectId}/canvas", {
      list: async () => {
        const projects = await listTokenProjects(auth, "canvas")
        return {
          resources: projects.map(p => ({
            uri: `opentv://projects/${p.id}/canvas`,
            name: p.name,
            title: p.name,
            description: `画布项目 ${p.name} 的当前版本与节点摘要`,
            mimeType: "application/json",
          })),
        }
      },
    }),
    {
      title: "项目画布摘要",
      description: "按项目 ID 读取画布当前版本、节点摘要与连线数量（实时校验项目访问权限）",
      mimeType: "application/json",
    },
    async (uri, variables) => {
      const rawId = Array.isArray(variables.projectId) ? variables.projectId[0] : variables.projectId
      const resolved = await resolveCanvasProject(auth, rawId)
      if (!resolved.ok) {
        const payload = (await resolved.response.json().catch(() => ({ error: "无权访问项目" }))) as Record<string, unknown>
        throw new Error(String(payload.error ?? "无权访问项目"))
      }
      const { graph, version } = await readCanvas(resolved.ctx.projectId)
      return {
        contents: [{
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify({
            projectId: resolved.ctx.projectId,
            link: "/canvas/" + resolved.ctx.projectId,
            version,
            edgeCount: graph.edges.length,
            nodes: graph.nodes.map(n => ({ id: n.id, type: n.type, title: n.data.title })),
          }),
        }],
      }
    },
  )

  // ── 提示词模板（Prompts）：把高频画布操作规范固化为可复用模板 ──
  // MCP 协议要求 prompt 参数均为字符串，这里统一用 z.string() 避免客户端传参校验冲突。
  server.registerPrompt(
    "canvas_review",
    {
      title: "审阅画布结构",
      description: "读取并校验指定画布的节点、连线和模型配置，输出问题清单与修复建议",
      argsSchema: {
        projectId: z.string().min(1).describe("目标画布项目 ID"),
        goal: z.string().optional().describe("本次审阅重点（可选）"),
      },
    },
    ({ projectId, goal }) => ({
      description: "画布结构审阅指令",
      messages: [{
        role: "user",
        content: {
          type: "text",
          text: [
            `请审阅 OpenTV 画布项目 ${projectId}。`,
            goal ? `审阅重点：${goal}` : null,
            "请按顺序执行：1) 调用 canvas_describe 读取版本与节点摘要；2) 调用 canvas_validate 检查端口、模型约束与引用写法；3) 如有问题，调用 canvas_get_nodes / canvas_get_edges 定位具体节点与连线。",
            "最后输出问题清单、影响说明和可执行的修复建议；未经确认不要直接修改画布。",
          ].filter(Boolean).join("\n"),
        },
      }],
    }),
  )

  server.registerPrompt(
    "canvas_plan_shots",
    {
      title: "规划分镜并写入画布",
      description: "按主题规划分镜节点，先 dryRun 预演再安全提交到画布",
      argsSchema: {
        projectId: z.string().min(1).describe("目标画布项目 ID"),
        topic: z.string().min(1).describe("短片主题或创意"),
        shotCount: z.string().optional().describe("期望镜头数，例如 3（可选）"),
      },
    },
    ({ projectId, topic, shotCount }) => ({
      description: "分镜规划与安全写入指令",
      messages: [{
        role: "user",
        content: {
          type: "text",
          text: [
            `请为 OpenTV 画布项目 ${projectId} 规划${shotCount ? ` ${shotCount} 镜` : "多镜"}短片方案，主题：${topic}。`,
            "操作步骤：1) 读取 canvas_describe 获取最新 version；2) 读取 model_list 与 canvas_get_types 确认可用模型与端口规则；3) 构造带唯一 commandId、baseVersion 和 $ref 引用的 canvas_apply 操作，先传 dryRun: true 预演校验；4) 确认无误后正式提交。",
            "若遇到 STALE_CONTENT 冲突，请重读最新 version 和目标字段后换新 commandId 重试。",
          ].join("\n"),
        },
      }],
    }),
  )

  return server
}
