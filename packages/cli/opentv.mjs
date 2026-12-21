#!/usr/bin/env node
import { callNode } from "../client/nodes.mjs"
import { basename, extname } from "node:path"
import { parseArgs } from "node:util"
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs"
import { canvasRequest } from "../client/canvas.mjs"

// 参数错误和服务端冲突使用不同退出码，方便脚本决定是否重新读取。
function fail(message, exitCode = 2) {
  throw Object.assign(new Error(message), { exitCode })
}

// 读取命令文件或标准输入，写入始终要求明确项目和版本。
async function main() {
  const { values, positionals: [group, action, target, method] } = parseArgs({ allowPositionals: true, options: {
    project: { type: "string" }, file: { type: "string" }, json: { type: "boolean" },
    "dry-run": { type: "boolean" }, type: { type: "string" },
  } })
  const path = ".opentv/project.json"
  const config = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {}
  const baseUrl = process.env.OPENTV_BASE_URL
  const projectId = values.project || process.env.OPENTV_PROJECT_ID || config.projectId
  const token = process.env.OPENTV_TOKEN
  if (!baseUrl) fail("请指定 OPENTV_BASE_URL")
  if (group === "use" && action) {
    mkdirSync(".opentv", { recursive: true })
    writeFileSync(path, JSON.stringify({ baseUrl, projectId: action }))
    return { projectId: action, baseUrl }
  }
  if (!projectId || (!values.project && !process.env.OPENTV_PROJECT_ID && config.baseUrl !== baseUrl)) fail("请指定当前站点的项目")
  if (!token) fail("请设置 OPENTV_TOKEN", 3)
  const client = { baseUrl, token, projectId }
  if (group === "assets" && action === "import" && target) {
    const mime = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
      ".mp4": "video/mp4", ".mov": "video/quicktime", ".mp3": "audio/mpeg", ".wav": "audio/wav" }[extname(target).toLowerCase()]
    if (!mime || values["dry-run"]) fail("文件格式不支持或请求了上传预览")
    const form = new FormData()
    form.set("file", new Blob([readFileSync(target)], { type: mime }), basename(target))
    return canvasRequest(client, form, false, { resource: "assets" })
  }
  if (["assets", "skills"].includes(group) && action === "list") return canvasRequest(client, undefined, false, { resource: group })
  if (group === "skills" && action === "get" && target) return canvasRequest(client, undefined, false, { resource: group, id: target })
  if (group === "nodes" && ["tools", "call"].includes(action)) {
    if (!target || (action === "call" && !method)) fail("请指定节点和函数")
    const args = values.file ? JSON.parse(readFileSync(values.file === "-" ? 0 : values.file, "utf8")) : {}
    return callNode(client, target, method, args, values["dry-run"])
  }
  if (group === "canvas" && action === "apply") {
    if (!values.file) fail("请指定 --file 文件名或 -")
    const batch = JSON.parse(readFileSync(values.file === "-" ? 0 : values.file, "utf8"))
    return canvasRequest(client, batch, values["dry-run"])
  }
  const { graph, version, userId, scopes } = await canvasRequest(client)
  if (group === "whoami") return { userId, projectId, scopes }
  if (group === "canvas" && action === "describe") return { projectId, version, graph }
  if (group === "nodes" && action === "list") return { version, nodes: graph.nodes.filter(n => !values.type || n.type === values.type) }
  if (group === "edges" && action === "list") return { version, edges: graph.edges }
  if (group === "nodes" && action === "get") {
    const node = graph.nodes.find(n => n.id === target)
    if (!node) fail("节点不存在", 4)
    return { version, node }
  }
  fail("支持 whoami、use、canvas describe/apply、nodes list/get、edges list")
}

try {
  console.log(JSON.stringify(await main()))
} catch (error) {
  console.error(JSON.stringify(error.result ?? { error: error.message }))
  process.exitCode = error.exitCode ?? (error.code === "ENOENT" || error instanceof SyntaxError || error.code?.startsWith("ERR_PARSE_ARGS") ? 2 : 6)
}
