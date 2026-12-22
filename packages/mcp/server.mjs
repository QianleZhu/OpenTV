import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, extname, join } from "node:path"
import { parseArgs } from "node:util"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { z } from "zod"
import { canvasRequest, projectsRequest } from "../client/canvas.mjs"
import { callNode } from "../client/nodes.mjs"

const { values } = parseArgs({ allowPositionals: true, options: { project: { type: "string" } } })
const projectCfg = existsSync(".opentv/project.json") ? JSON.parse(readFileSync(".opentv/project.json", "utf8")) : {}
const baseUrl = process.env.OPENTV_BASE_URL || projectCfg.baseUrl
const credPath = join(homedir(), ".opentv", "credentials.json")
const storedToken = existsSync(credPath) ? JSON.parse(readFileSync(credPath, "utf8"))?.[baseUrl] : undefined

// 凭证只在进程启动时读取，projectId 改为可选默认项（用户级令牌可在工具调用中按需指定任意项目）。
const defaultProjectId = values.project || process.env.OPENTV_PROJECT_ID || (projectCfg.baseUrl === baseUrl ? projectCfg.projectId : undefined)
const auth = { baseUrl, token: process.env.OPENTV_TOKEN || storedToken }
const clientFor = projectId => {
  const target = projectId || defaultProjectId
  if (!target) throw new Error("请先指定 projectId（可先调用 project_list 查看可用项目）")
  return { ...auth, projectId: target }
}

const server = new McpServer({ name: "opentv-canvas", version: "1.0.0" })
const id = z.string().min(1)
const optionalProject = z.string().min(1).optional()
const record = z.record(z.string(), z.unknown())

// 将接口冲突详情交给调用方重新规划。
function tool(name, description, inputSchema, run) {
  server.registerTool(name, { description, inputSchema }, async args => {
    try {
      const result = await run(args)
      return { content: [{ type: "text", text: JSON.stringify(result) }] }
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: JSON.stringify(error.result ?? { error: error.message }) }] }
    }
  })
}

// ── 项目管理（无需预先配置 projectId）──
tool("project_list", "列出当前用户有权访问的项目（可按 kind 过滤）", {
  kind: z.enum(["canvas", "workflow"]).optional(),
}, ({ kind }) => projectsRequest(auth, { query: { kind } }))

tool("project_get", "查看指定项目的详情与画布统计", {
  projectId: id,
}, ({ projectId }) => projectsRequest(auth, { projectId }))

tool("project_create", "创建新项目（默认画布项目，需用户级令牌与 edit 权限）", {
  name: z.string().trim().min(1).max(60).optional(),
  kind: z.enum(["canvas", "workflow"]).optional(),
  organizationId: id.optional(),
}, body => projectsRequest(auth, { method: "POST", body }))

tool("project_delete", "软删除指定项目（需用户级令牌与 delete 权限）", {
  projectId: id,
}, ({ projectId }) => projectsRequest(auth, { method: "DELETE", projectId }))

// ── 画布读写（projectId 可省略以使用默认项目，或传任意有权访问的项目）──
tool("canvas_describe", "读取画布版本、链接和节点摘要", {
  projectId: optionalProject,
}, async ({ projectId }) => {
  const { graph, version, projectId: target, projectName, link } = await canvasRequest(clientFor(projectId))
  return { projectId: target, projectName, link, version, nodes: graph.nodes.map(n => ({ id: n.id, type: n.type, title: n.data.title })) }
})
tool("canvas_search", "按标题或类型分页搜索节点", {
  projectId: optionalProject, query: z.string().optional(), type: z.string().optional(), offset: z.number().int().nonnegative().optional(),
}, ({ projectId, query, type, offset }) => canvasRequest(clientFor(projectId), undefined, false, {
  resource: "search",
  ...(query ? { q: query } : {}),
  ...(type ? { type } : {}),
  ...(offset ? { offset: String(offset) } : {}),
}))
tool("canvas_get_types", "读取节点类型、端口和可编辑字段规则", {
  projectId: optionalProject,
}, ({ projectId }) => canvasRequest(clientFor(projectId), undefined, false, { resource: "types" }))
tool("canvas_get_nodes", "按 ID 读取节点详情，单节点长文本支持 offset 分页", {
  projectId: optionalProject, ids: z.array(id).min(1), offset: z.number().int().nonnegative().optional(),
}, async ({ projectId, ids, offset }) => {
  const client = clientFor(projectId)
  if (ids.length === 1 && offset !== undefined) {
    return canvasRequest(client, undefined, false, { resource: "node", id: ids[0], offset: String(offset) })
  }
  const { graph, version } = await canvasRequest(client)
  return { projectId: client.projectId, version, nodes: graph.nodes.filter(n => ids.includes(n.id)) }
})
tool("canvas_get_edges", "读取连线，可按节点过滤上下游", {
  projectId: optionalProject, nodeId: id.optional(),
}, async ({ projectId, nodeId }) => {
  const client = clientFor(projectId)
  const { graph, version } = await canvasRequest(client)
  const edges = nodeId ? graph.edges.filter(e => e.source === nodeId || e.target === nodeId) : graph.edges
  return { projectId: client.projectId, version, edges }
})
tool("canvas_validate", "校验连线端口、模型约束与引用写法", {
  projectId: optionalProject,
}, ({ projectId }) => canvasRequest(clientFor(projectId), undefined, false, { resource: "validate" }))
tool("canvas_layout", "排列指定节点，可传 skipIds 跳过人工移动节点", {
  projectId: optionalProject, commandId: id, baseVersion: id.nullable(), nodes: z.array(id).min(1),
  direction: z.enum(["LR", "TB"]).default("LR"), skipIds: z.array(id).optional(), dryRun: z.boolean().optional(),
}, ({ projectId, commandId, baseVersion, nodes, direction, skipIds, dryRun }) => canvasRequest(clientFor(projectId), {
  commandId, baseVersion, operations: [{ op: "layout", nodes, direction, ...(skipIds ? { skipIds } : {}) }],
}, dryRun))
tool("canvas_apply", "批量创建、修改、移动、连线或布局，支持 dryRun", {
  projectId: optionalProject, commandId: id, baseVersion: id.nullable(), operations: z.array(record), dryRun: z.boolean().optional(),
}, ({ projectId, dryRun, ...batch }) => canvasRequest(clientFor(projectId), batch, dryRun))
tool("node_get_tools", "查询节点允许调用的函数", {
  projectId: optionalProject, id,
}, args => callNode(clientFor(args.projectId), args.id))
tool("node_call", "调用节点函数，写入需 commandId、baseVersion 和 expected", {
  projectId: optionalProject, id, name: id, args: record.optional(), dryRun: z.boolean().optional(),
}, args => callNode(clientFor(args.projectId), args.id, args.name, args.args, args.dryRun))
tool("asset_list", "列出项目素材库资产", {
  projectId: optionalProject,
}, ({ projectId }) => canvasRequest(clientFor(projectId), undefined, false, { resource: "assets" }))
tool("asset_get", "读取单个素材详情", {
  projectId: optionalProject, id,
}, ({ projectId, id: assetId }) => canvasRequest(clientFor(projectId), undefined, false, { resource: "assets", id: assetId }))
tool("asset_import", "将本地图片/视频/音频上传到当前项目素材库", {
  projectId: optionalProject, filePath: id,
}, ({ projectId, filePath }) => {
  const mime = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
    ".mp4": "video/mp4", ".mov": "video/quicktime", ".mp3": "audio/mpeg", ".wav": "audio/wav" }[extname(filePath).toLowerCase()]
  if (!mime) throw new Error("不支持的本地文件格式")
  const form = new FormData()
  form.set("file", new Blob([readFileSync(filePath)], { type: mime }), basename(filePath))
  return canvasRequest(clientFor(projectId), form, false, { resource: "assets" })
})
tool("asset_attach", "将已有项目素材以节点形式放到画布上", {
  projectId: optionalProject, commandId: id, baseVersion: id.nullable(), assetId: id, type: z.enum(["image", "video"]),
  title: z.string().optional(), x: z.number().optional(), y: z.number().optional(), dryRun: z.boolean().optional(),
}, ({ projectId, commandId, baseVersion, assetId, type, title, x, y, dryRun }) => canvasRequest(clientFor(projectId), {
  commandId, baseVersion,
  operations: [{ op: "create_node", ref: "asset", assetId, type, fields: title ? { title } : {},
    ...(x !== undefined && y !== undefined ? { position: { x, y } } : {}) }],
}, dryRun))
tool("skill_list", "列出当前组织技巧库目录", {
  projectId: optionalProject,
}, ({ projectId }) => canvasRequest(clientFor(projectId), undefined, false, { resource: "skills" }))
tool("skill_read", "按技巧 ID 读取全文", {
  projectId: optionalProject, id,
}, ({ projectId, id: skillId }) => canvasRequest(clientFor(projectId), undefined, false, { resource: "skills", id: skillId }))
tool("model_list", "查询当前可用图片/视频/对话模型及约束", {}, () => projectsRequest(auth, { query: { resource: "models" } }))

await server.connect(new StdioServerTransport())
