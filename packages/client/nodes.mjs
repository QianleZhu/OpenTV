import { canvasRequest } from "./canvas.mjs"

function stripHtml(html) {
  return String(html ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>\s*<p>/gi, "\n").replace(/<[^>]+>/g, "")
}

// 按实例和当前权限发现函数，分镜与组壳只开放读取函数。
export async function callNode(client, id, name, args = {}, dryRun = false) {
  const { graph, version, scopes } = await canvasRequest(client)
  const node = graph.nodes.find(n => n.id === id)
  if (!node) throw Object.assign(new Error("未找到节点"), { exitCode: 4 })
  const editable = scopes.includes("edit") && !node.data?.scriptNodeId && !node.parentId && !node.data?.uploaded
  const tools = ["getConfig"]
  if (node.type === "text") {
    tools.push("getContent", "getText", ...(editable ? ["setContent", "setText", "appendContent", "replaceText"] : []))
  } else if (["image", "video"].includes(node.type)) {
    tools.push("getPrompt", "getReferences", "getOutput", ...(editable ? ["setPrompt", "setConfig"] : []))
  } else if (node.type === "script") {
    tools.push("getStory", "listShots", "getShot", "listAssets")
  } else if (node.type === "videoScript") {
    tools.push("getContent", "getOutput")
  } else if (["audio", "composition"].includes(node.type)) {
    tools.push("getOutput")
  }
  if (!name) return { id, type: node.type, version, tools }
  if (!tools.includes(name)) throw Object.assign(new Error("节点未开放此函数"), { exitCode: 3 })
  if (name === "getConfig") return { id, version, fields: node.data }
  if (name === "getText" || name === "getContent") {
    const raw = node.data?.content ?? ""
    return { id, version, content: raw, text: stripHtml(raw) }
  }
  if (name === "getPrompt") return { id, version, prompt: node.data?.prompt ?? "" }
  if (name === "getReferences") {
    const incoming = graph.edges.filter(e => e.target === id).map(e => {
      const source = graph.nodes.find(n => n.id === e.source)
      return { edgeId: e.id, nodeId: e.source, type: source?.type, title: source?.data?.title, url: source?.data?.url ?? null }
    })
    return { id, version, seedUrl: node.data?.seedUrl ?? null, references: incoming }
  }
  if (name === "getOutput") {
    return { id, version, url: node.data?.url ?? null, mediaType: node.data?.mediaType ?? null }
  }
  if (["getStory", "listShots", "getShot", "listAssets"].includes(name)) {
    const { record } = await canvasRequest(client, undefined, false, { resource: "storyboard", nodeId: id })
    if (name === "getStory") return { id, version: record.updatedAt ?? version, story: record.story, stage: record.stage, status: record.status }
    if (name === "listShots") return { id, version: record.updatedAt ?? version, shots: record.shots }
    if (name === "listAssets") return { id, version: record.updatedAt ?? version, assets: record.assets }
    const shot = (record.shots ?? []).find(s => s.id === args.shotId)
    if (!shot) throw Object.assign(new Error("未找到分镜"), { exitCode: 4 })
    return { id, version: record.updatedAt ?? version, shot }
  }
  if (!args.commandId || !args.baseVersion || !args.expected) {
    throw Object.assign(new Error("写入需要 commandId、baseVersion 和 expected 原值"), { exitCode: 2 })
  }
  let fields
  if (name === "setText" || name === "setContent") {
    fields = { content: args.content }
  } else if (name === "appendContent") {
    const baseText = stripHtml(node.data?.content ?? "")
    fields = { content: baseText ? baseText + "\n" + String(args.content ?? "") : String(args.content ?? "") }
  } else if (name === "replaceText") {
    const baseText = stripHtml(node.data?.content ?? "")
    if (!args.find || !baseText.includes(String(args.find))) {
      throw Object.assign(new Error("未找到待替换文本"), { exitCode: 1 })
    }
    fields = { content: baseText.replace(String(args.find), String(args.replace ?? "")) }
  } else if (name === "setPrompt") {
    fields = { prompt: args.prompt }
  } else {
    fields = args.fields
  }
  return canvasRequest(client, {
    commandId: args.commandId, baseVersion: args.baseVersion,
    operations: [{ op: "update_node", id, fields, expected: args.expected }],
  }, dryRun)
}
