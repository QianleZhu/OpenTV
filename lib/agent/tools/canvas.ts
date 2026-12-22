import type { AgentTool } from "@earendil-works/pi-agent-core"
import type { CanvasAgentRun } from "@prisma/client"
import { z } from "zod"
import { prisma } from "@/lib/db"
import { commands, compileCommands } from "@/lib/canvas/commands"
import type { Graph } from "@/lib/canvas/delta"
import { submitBatch } from "@/lib/canvas/submit"
import { listCanvasModels, validateCanvasGraph } from "@/lib/canvas/validate"
import { getStoryboard } from "@/lib/script/store"
import { getAgentConfig } from "../config-store"
import { findAccessibleProject } from "@/lib/projects/access"

function stripHtml(html: unknown) {
  return String(html ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>\s*<p>/gi, "\n").replace(/<[^>]+>/g, "")
}

// 写入范围由服务端冻结，引用模式不接受新建节点、删除或未引用的连线端点；整画布模式支持放入项目素材但仍禁用删除。
export function permitted(run: Pick<CanvasAgentRun, "mode" | "scope" | "refs">, ops: z.infer<typeof commands>["operations"]) {
  if (run.mode !== "agent" || run.scope === "none") return false
  return ops.every(op => {
    if (op.op === "delete_node") return false
    if (run.scope === "canvas") return true
    if (op.op === "create_node") return false
    if (op.op === "disconnect") {
      return Boolean(op.source && op.target && run.refs.includes(op.source) && run.refs.includes(op.target))
    }
    const ids = op.op === "layout" ? op.nodes : op.op === "connect" ? [op.source, op.target] : [op.id]
    return ids.every(id => run.refs.includes(id))
  })
}

// 每次执行重新读取项目成员权限和当前版本。模型只拿到请求范围内的数据。
export function canvasTools(run: CanvasAgentRun, projectId: string, enabled: string[]) {
  const tools: AgentTool[] = []
  let waiting = false
  const read = new Map<string, string>()
  const pages = new Map<string, { version: string; next: number }>()

  // 统一校验模型入参，工具失败交回循环处理。
  function register<T extends z.ZodObject>(name: string, description: string, schema: T,
    invoke: (input: z.infer<T>, callId: string, organizationId: string) => Promise<unknown>) {
    tools.push({ name, label: name, description, parameters: z.toJSONSchema(schema, { io: "input" }),
      execute: async (callId, raw, signal) => {
        if (signal?.aborted || waiting) throw new Error("本轮已暂停")
        const project = await findAccessibleProject(projectId, run.userId)
        if (!project || project.kind !== "canvas") throw new Error("画布访问已失效")
        const result = await invoke(schema.parse(raw), callId, project.organizationId)
        return { content: [{ type: "text", text: JSON.stringify(result) }], details: result }
      },
    })
  }

  register("canvas_describe", "读取画布版本和节点摘要", z.object({}), async () => {
    const row = await prisma.canvas.findUnique({ where: { projectId } })
    const graph = (row?.graph ?? { nodes: [], edges: [] }) as unknown as Graph
    return {
      version: row?.updatedAt.toISOString() ?? null,
      nodeCount: graph.nodes.length,
      edgeCount: graph.edges.length,
      nodes: graph.nodes.slice(0, 50).map(n => ({ id: n.id, type: n.type, title: n.data.title })),
    }
  })

  // 搜索只返回摘要，正文按需分页。
  register("canvas_search", "按标题和类型查询节点，返回版本与摘要", z.object({
    query: z.string().optional(), type: z.string().optional(), offset: z.int().nonnegative().default(0),
  }), async ({ query, type, offset }) => {
    const row = await prisma.canvas.findUnique({ where: { projectId } })
    const graph = row?.graph as unknown as Graph | undefined
    const nodes = (graph?.nodes ?? []).filter(n => (!type || n.type === type) && (!query || String(n.data.title ?? "").includes(query)))
    return { version: row?.updatedAt.toISOString() ?? null, nextOffset: offset + 30 < nodes.length ? offset + 30 : null,
      nodes: nodes.slice(offset, offset + 30).map(n => ({ id: n.id, type: n.type, title: n.data.title, position: n.position })) }
  })

  register("canvas_read", "按节点 ID 读取配置和相邻连线，按 nextOffset 读完全文再修改", z.object({
    id: z.string(), offset: z.int().nonnegative().default(0),
  }), async ({ id, offset }) => {
    const row = await prisma.canvas.findUniqueOrThrow({ where: { projectId } })
    const graph = row.graph as unknown as Graph
    const node = graph.nodes.find(n => n.id === id)
    if (!node) throw new Error("节点不存在")
    const version = row.updatedAt.toISOString()
    const text = JSON.stringify(node)
    const end = offset + 4000
    // 只有同版本连续读完所有页，才允许全文改写。
    const page = pages.get(id)
    if (offset && (page?.version !== version || page.next !== offset)) throw new Error("请从头连续读取当前版本")
    if (end >= text.length) read.set(id, version)
    else pages.set(id, { version, next: end })
    return { version, id, content: text.slice(offset, end), nextOffset: end >= text.length ? null : end,
      edges: graph.edges.filter(e => e.source === id || e.target === id) }
  })

  register("canvas_get_edges", "读取画布连线，可按节点 ID 过滤上下游", z.object({
    nodeId: z.string().optional(),
  }), async ({ nodeId }) => {
    const row = await prisma.canvas.findUnique({ where: { projectId } })
    const graph = (row?.graph ?? { nodes: [], edges: [] }) as unknown as Graph
    const edges = nodeId ? graph.edges.filter(e => e.source === nodeId || e.target === nodeId) : graph.edges
    return { version: row?.updatedAt.toISOString() ?? null, edges }
  })

  register("canvas_validate", "检查画布连线、模型参数、引用写法是否合法", z.object({}), async () => {
    const row = await prisma.canvas.findUnique({ where: { projectId } })
    const graph = (row?.graph ?? { nodes: [], edges: [] }) as unknown as Graph
    return { version: row?.updatedAt.toISOString() ?? null, ...validateCanvasGraph(graph) }
  })

  register("node_get_tools", "按节点实例查询可用的只读/配置函数", z.object({ id: z.string() }), async ({ id }) => {
    const row = await prisma.canvas.findUnique({ where: { projectId } })
    const graph = (row?.graph ?? { nodes: [], edges: [] }) as unknown as Graph
    const node = graph.nodes.find(n => n.id === id)
    if (!node) throw new Error("节点不存在")
    const list = ["getConfig"]
    if (node.type === "text") list.push("getContent")
    else if (node.type === "image" || node.type === "video") list.push("getPrompt", "getReferences", "getOutput")
    else if (node.type === "script") list.push("getStory", "listShots", "getShot", "listAssets")
    else if (node.type === "videoScript") list.push("getContent", "getOutput")
    else if (node.type === "audio" || node.type === "composition") list.push("getOutput")
    return { id, type: node.type, version: row?.updatedAt.toISOString() ?? null, tools: list }
  })

  register("node_call", "调用节点的查询函数读取正文、参考图、产物或分镜明细", z.object({
    id: z.string(),
    name: z.enum(["getConfig", "getContent", "getPrompt", "getReferences", "getOutput", "getStory", "listShots", "getShot", "listAssets"]),
    shotId: z.string().optional(),
  }), async ({ id, name, shotId }) => {
    const row = await prisma.canvas.findUnique({ where: { projectId } })
    const graph = (row?.graph ?? { nodes: [], edges: [] }) as unknown as Graph
    const node = graph.nodes.find(n => n.id === id)
    if (!node) throw new Error("节点不存在")
    const version = row?.updatedAt.toISOString() ?? null
    if (name === "getConfig") return { id, version, fields: node.data }
    if (name === "getContent") return { id, version, text: stripHtml(node.data.content), html: node.data.content ?? "" }
    if (name === "getPrompt") return { id, version, prompt: node.data.prompt ?? "" }
    if (name === "getOutput") return { id, version, url: node.data.url ?? null, mediaType: node.data.mediaType ?? null }
    if (name === "getReferences") {
      const refs = graph.edges.filter(e => e.target === id).map(e => {
        const src = graph.nodes.find(n => n.id === e.source)
        return { edgeId: e.id, nodeId: e.source, type: src?.type, title: src?.data.title, url: src?.data.url ?? null }
      })
      return { id, version, seedUrl: node.data.seedUrl ?? null, references: refs }
    }
    const record = await getStoryboard(projectId, id)
    if (!record) throw new Error("分镜记录不存在")
    if (name === "getStory") return { id, story: record.story, stage: record.stage, status: record.status }
    if (name === "listShots") return { id, shots: record.shots }
    if (name === "listAssets") return { id, assets: record.assets }
    const shot = record.shots.find(s => s.id === shotId)
    if (!shot) throw new Error("未找到分镜")
    return { id, shot }
  })

  register("asset_list", "列出当前项目素材库中的图片、视频和音频资产", z.object({}), async () => {
    const items = await prisma.asset.findMany({
      where: { projectId, deletedAt: null },
      select: { id: true, kind: true, url: true, meta: true },
      orderBy: { createdAt: "desc" },
      take: 50,
    })
    return { items }
  })

  register("model_list", "查询当前可用图片、视频和对话模型及其参数约束", z.object({}), async () => listCanvasModels())

  register("read_skill", "按技巧 ID 读取当前组织的技巧全文", z.object({ id: z.string() }), async ({ id }, _, organizationId) =>
    prisma.promptSkill.findFirst({ where: { id, organizationId, deletedAt: null }, select: { name: true, body: true } }))

  register("plan_todos", "更新当前任务的执行步骤清单", z.object({
    items: z.array(z.object({ title: z.string().min(1), done: z.boolean().default(false) })).min(1),
  }), async ({ items }) => ({ items }))

  register("self_check", "记录自检结论并核对画布合法性", z.object({
    summary: z.string().min(1),
  }), async ({ summary }) => {
    const row = await prisma.canvas.findUnique({ where: { projectId } })
    const graph = (row?.graph ?? { nodes: [], edges: [] }) as unknown as Graph
    return { summary, ...validateCanvasGraph(graph) }
  })

  // 等待内容先持久化，刷新页面后仍能批准或回答。
  for (const name of run.mode === "plan" ? ["ask_user", "submit_plan"] : ["ask_user"]) {
    register(name, name === "ask_user" ? "提出必须由用户回答的问题，可附带快捷选项" : "提交完整计划等待批准", z.object({
      text: z.string().min(1),
      options: z.array(z.string().min(1)).max(6).optional(),
    }), async ({ text, options }, callId) => {
      const status = name === "ask_user" ? "waiting_question" : "waiting_approval"
      const pending = { callId, text, ...(options?.length ? { options } : {}) }
      const saved = await prisma.canvasAgentRun.updateMany({ where: { id: run.id, status: "running" }, data: { status, pending } })
      if (!saved.count) throw new Error("运行已结束")
      waiting = true
      return { status, ...pending }
    })
  }

  if (run.mode === "agent" && run.scope !== "none" && enabled.includes("update_node")) {
    register("canvas_apply", "按读到的版本提交一批画布操作，创建后用 $ref 连线，不生成媒体",
      commands.omit({ commandId: true }), async ({ baseVersion, operations }, callId) => {
        const config = await getAgentConfig(projectId, run.userId)
        if (!config.tools.includes("update_node") || !permitted(run, operations)) throw new Error("本轮无此写入权限")
        const row = await prisma.canvas.findUnique({ where: { projectId } })
        if ((row?.updatedAt.toISOString() ?? null) !== baseVersion) throw new Error("STALE_CONTENT，请重新读取")
        for (const op of operations) {
          if (op.op === "update_node" && !op.id.startsWith("$") && read.get(op.id) !== baseVersion) throw new Error("请先读取节点全文")
        }
        const assetIds = operations.flatMap(op => op.op === "create_node" && op.assetId ? [op.assetId] : [])
        const assets = assetIds.length ? await prisma.asset.findMany({
          where: { projectId, id: { in: assetIds }, deletedAt: null },
          select: { id: true, kind: true, url: true },
        }) : []
        const batchId = run.id + "-" + callId
        const graph = (row?.graph ?? { nodes: [], edges: [] }) as unknown as Graph
        const { refs, skipped, nodes, edges } = compileCommands(graph, { commandId: batchId, baseVersion, operations }, assets)
        const result = await submitBatch(projectId, "agent:" + run.userId, { batchId, baseVersion, nodes, edges }, { refs, skipped })
        if (result.status !== 200) throw new Error("画布提交冲突，请重新读取")
        return { commandId: batchId, version: result.body.version, refs, skipped }
      })
  }
  return { tools, waiting: () => waiting }
}
