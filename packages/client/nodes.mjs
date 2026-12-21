import { canvasRequest } from "./canvas.mjs"

// 按实例和当前权限发现函数，分镜绑定只能读取。
export async function callNode(client, id, name, args = {}, dryRun = false) {
  const { graph, version, scopes } = await canvasRequest(client)
  const node = graph.nodes.find(n => n.id === id)
  if (!node) throw Object.assign(new Error("未找到节点"), { exitCode: 4 })
  const tools = ["getConfig"]
  const editable = scopes.includes("edit") && !node.data.scriptNodeId && !node.parentId && !node.data.uploaded
  if (node.type === "text") tools.push("getText", ...(editable ? ["setText"] : []))
  if (["image", "video"].includes(node.type)) tools.push("getPrompt", ...(editable ? ["setPrompt", "setConfig"] : []))
  if (!name) return { id, version, tools }
  if (!tools.includes(name)) throw Object.assign(new Error("节点未开放此函数"), { exitCode: 3 })
  if (name === "getConfig") return { id, version, fields: node.data }
  if (name === "getText") return { id, version, content: node.data.content ?? "" }
  if (name === "getPrompt") return { id, version, prompt: node.data.prompt ?? "" }
  if (!args.commandId || !args.baseVersion || !args.expected) {
    throw Object.assign(new Error("写入需要 commandId、baseVersion 和 expected 原值"), { exitCode: 2 })
  }
  const fields = name === "setText" ? { content: args.content } : name === "setPrompt" ? { prompt: args.prompt } : args.fields
  return canvasRequest(client, { commandId: args.commandId, baseVersion: args.baseVersion,
    operations: [{ op: "update_node", id, fields, expected: args.expected }] }, dryRun)
}
