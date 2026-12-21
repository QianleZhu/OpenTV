import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, extname, join } from "node:path"
import { parseArgs } from "node:util"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { z } from "zod"
import { canvasRequest } from "../client/canvas.mjs"
import { callNode } from "../client/nodes.mjs"

const { values } = parseArgs({ allowPositionals: true, options: { project: { type: "string" } } })
const projectCfg = existsSync(".opentv/project.json") ? JSON.parse(readFileSync(".opentv/project.json", "utf8")) : {}
const baseUrl = process.env.OPENTV_BASE_URL || projectCfg.baseUrl
const credPath = join(homedir(), ".opentv", "credentials.json")
const storedToken = existsSync(credPath) ? JSON.parse(readFileSync(credPath, "utf8"))?.[baseUrl] : undefined

// 凭证只在进程启动时读取，模型无法更换站点或跨项目写入。
const client = {
  baseUrl,
  projectId: values.project || process.env.OPENTV_PROJECT_ID || projectCfg.projectId,
  token: process.env.OPENTV_TOKEN || storedToken,
}
const server = new McpServer({ name: "opentv-canvas", version: "1.0.0" })
const id = z.string().min(1)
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

tool("canvas_describe", "读取画布版本、链接和节点摘要", {}, async () => {
  const { graph, version, projectId, projectName, link } = await canvasRequest(client)
  return { projectId, projectName, link, version, nodes: graph.nodes.map(n => ({ id: n.id, type: n.type, title: n.data.title })) }
})
tool("canvas_search", "按标题或类型分页搜索节点", {
  query: z.string().optional(), type: z.string().optional(), offset: z.number().int().nonnegative().optional(),
}, ({ query, type, offset }) => canvasRequest(client, undefined, false, {
  resource: "search",
  ...(query ? { q: query } : {}),
  ...(type ? { type } : {}),
  ...(offset ? { offset: String(offset) } : {}),
}))
tool("canvas_get_types", "读取节点类型、端口和可编辑字段规则", {}, () => canvasRequest(client, undefined, false, { resource: "types" }))
tool("canvas_get_nodes", "按 ID 读取节点详情，单节点长文本支持 offset 分页", {
  ids: z.array(id).min(1), offset: z.number().int().nonnegative().optional(),
}, async ({ ids, offset }) => {
  if (ids.length === 1 && offset !== undefined) {
    return canvasRequest(client, undefined, false, { resource: "node", id: ids[0], offset: String(offset) })
  }
  const { graph, version } = await canvasRequest(client)
  return { version, nodes: graph.nodes.filter(n => ids.includes(n.id)) }
})
tool("canvas_get_edges", "读取连线，可按节点过滤上下游", { nodeId: id.optional() }, async ({ nodeId }) => {
  const { graph, version } = await canvasRequest(client)
  const edges = nodeId ? graph.edges.filter(e => e.source === nodeId || e.target === nodeId) : graph.edges
  return { version, edges }
})
tool("canvas_validate", "校验连线端口、模型约束与引用写法", {}, () => canvasRequest(client, undefined, false, { resource: "validate" }))
tool("canvas_layout", "排列指定节点，可传 skipIds 跳过人工移动节点", {
  commandId: id, baseVersion: id.nullable(), nodes: z.array(id).min(1),
  direction: z.enum(["LR", "TB"]).default("LR"), skipIds: z.array(id).optional(), dryRun: z.boolean().optional(),
}, ({ commandId, baseVersion, nodes, direction, skipIds, dryRun }) => canvasRequest(client, {
  commandId, baseVersion, operations: [{ op: "layout", nodes, direction, ...(skipIds ? { skipIds } : {}) }],
}, dryRun))
tool("canvas_apply", "批量创建、修改、移动、连线或布局，支持 dryRun", {
  commandId: id, baseVersion: id.nullable(), operations: z.array(record), dryRun: z.boolean().optional(),
}, ({ dryRun, ...batch }) => canvasRequest(client, batch, dryRun))
tool("node_get_tools", "查询节点允许调用的函数", { id }, args => callNode(client, args.id))
tool("node_call", "调用节点函数，写入需 commandId、baseVersion 和 expected", {
  id, name: id, args: record.optional(), dryRun: z.boolean().optional(),
}, args => callNode(client, args.id, args.name, args.args, args.dryRun))
tool("asset_list", "列出项目素材库资产", {}, () => canvasRequest(client, undefined, false, { resource: "assets" }))
tool("asset_get", "读取单个素材详情", { id }, ({ id: assetId }) => canvasRequest(client, undefined, false, { resource: "assets", id: assetId }))
tool("asset_import", "将本地图片/视频/音频上传到当前项目素材库", { filePath: id }, ({ filePath }) => {
  const mime = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
    ".mp4": "video/mp4", ".mov": "video/quicktime", ".mp3": "audio/mpeg", ".wav": "audio/wav" }[extname(filePath).toLowerCase()]
  if (!mime) throw new Error("不支持的本地文件格式")
  const form = new FormData()
  form.set("file", new Blob([readFileSync(filePath)], { type: mime }), basename(filePath))
  return canvasRequest(client, form, false, { resource: "assets" })
})
tool("asset_attach", "将已有项目素材以节点形式放到画布上", {
  commandId: id, baseVersion: id.nullable(), assetId: id, type: z.enum(["image", "video"]),
  title: z.string().optional(), x: z.number().optional(), y: z.number().optional(), dryRun: z.boolean().optional(),
}, ({ commandId, baseVersion, assetId, type, title, x, y, dryRun }) => canvasRequest(client, {
  commandId, baseVersion,
  operations: [{ op: "create_node", ref: "asset", assetId, type, fields: title ? { title } : {},
    ...(x !== undefined && y !== undefined ? { position: { x, y } } : {}) }],
}, dryRun))
tool("skill_list", "列出当前组织技巧库目录", {}, () => canvasRequest(client, undefined, false, { resource: "skills" }))
tool("skill_read", "按技巧 ID 读取全文", { id }, ({ id: skillId }) => canvasRequest(client, undefined, false, { resource: "skills", id: skillId }))
tool("model_list", "查询当前可用图片/视频/对话模型及约束", {}, () => canvasRequest(client, undefined, false, { resource: "models" }))

await server.connect(new StdioServerTransport())
