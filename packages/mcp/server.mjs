import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { z } from "zod"
import { canvasRequest } from "../client/canvas.mjs"
import { callNode } from "../client/nodes.mjs"

// 凭证只在进程启动时读取，模型无法更换站点。
const client = { baseUrl: process.env.OPENTV_BASE_URL, projectId: process.env.OPENTV_PROJECT_ID, token: process.env.OPENTV_TOKEN }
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

tool("canvas_describe", "读取画布版本和节点摘要", {}, async () => {
  const { graph, version, projectId } = await canvasRequest(client)
  return { projectId, version, nodes: graph.nodes.map(n => ({ id: n.id, type: n.type, title: n.data.title })) }
})
tool("canvas_get_types", "读取节点类型和端口", {}, () => canvasRequest(client, undefined, false, { resource: "types" }))
tool("canvas_get_nodes", "按 ID 读取完整节点", { ids: z.array(id) }, async ({ ids }) => {
  const { graph, version } = await canvasRequest(client)
  return { version, nodes: graph.nodes.filter(n => ids.includes(n.id)) }
})
tool("canvas_get_edges", "读取连线", {}, async () => {
  const { graph, version } = await canvasRequest(client)
  return { version, edges: graph.edges }
})
tool("node_get_tools", "查询节点允许调用的函数", { id }, args => callNode(client, args.id))
tool("node_call", "调用节点函数，写入需 commandId、baseVersion 和 expected", {
  id, name: id, args: record.optional(), dryRun: z.boolean().optional(),
}, args => callNode(client, args.id, args.name, args.args, args.dryRun))
tool("canvas_apply", "批量创建、修改、移动、连线或布局，支持 dryRun", {
  commandId: id, baseVersion: id.nullable(), operations: z.array(record), dryRun: z.boolean().optional(),
}, ({ dryRun, ...batch }) => canvasRequest(client, batch, dryRun))

await server.connect(new StdioServerTransport())
