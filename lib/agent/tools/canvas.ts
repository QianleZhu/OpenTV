import type { AgentTool } from "@earendil-works/pi-agent-core"
import type { CanvasAgentRun } from "@prisma/client"
import { z } from "zod"
import { prisma } from "@/lib/db"
import { commands, compileCommands } from "@/lib/canvas/commands"
import type { Graph } from "@/lib/canvas/delta"
import { submitBatch } from "@/lib/canvas/submit"
import { getAgentConfig } from "../config-store"
import { findAccessibleProject } from "@/lib/projects/access"

// 写入范围由服务端冻结，引用模式不接受临时节点、删除或未引用的连线端点。
export function permitted(run: Pick<CanvasAgentRun, "mode" | "scope" | "refs">, ops: z.infer<typeof commands>["operations"]) {
  if (run.mode !== "agent" || run.scope === "none") return false
  return ops.every(op => {
    if (op.op === "delete_node" || (op.op === "create_node" && op.assetId)) return false
    if (run.scope === "canvas") return true
    if (op.op === "create_node") return false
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
    return { version, content: text.slice(offset, end), nextOffset: end >= text.length ? null : end,
      edges: graph.edges.filter(e => e.source === id || e.target === id) }
  })
  register("read_skill", "按技巧 ID 读取当前组织的技巧全文", z.object({ id: z.string() }), async ({ id }, _, organizationId) =>
    prisma.promptSkill.findFirst({ where: { id, organizationId, deletedAt: null }, select: { name: true, body: true } }))

  // 等待内容先持久化，刷新页面后仍能批准或回答。
  for (const name of run.mode === "plan" ? ["ask_user", "submit_plan"] : ["ask_user"]) {
    register(name, name === "ask_user" ? "提出必须由用户回答的问题" : "提交完整计划等待批准", z.object({
      text: z.string().min(1),
    }), async ({ text }, callId) => {
      const status = name === "ask_user" ? "waiting_question" : "waiting_approval"
      const pending = { callId, text }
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
        const batchId = run.id + "-" + callId
        const graph = (row?.graph ?? { nodes: [], edges: [] }) as unknown as Graph
        const { refs, nodes, edges } = compileCommands(graph, { commandId: batchId, baseVersion, operations })
        const result = await submitBatch(projectId, "agent:" + run.userId, { batchId, baseVersion, nodes, edges }, { refs })
        if (result.status !== 200) throw new Error("画布提交冲突，请重新读取")
        return { commandId: batchId, version: result.body.version, refs }
      })
  }
  return { tools, waiting: () => waiting }
}
