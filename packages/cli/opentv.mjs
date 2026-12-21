#!/usr/bin/env node
import { spawn } from "node:child_process"
import { homedir } from "node:os"
import { basename, dirname, extname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs"
import { createInterface } from "node:readline/promises"
import { canvasRequest } from "../client/canvas.mjs"
import { callNode } from "../client/nodes.mjs"

const CRED_DIR = join(homedir(), ".opentv")
const CRED_FILE = join(CRED_DIR, "credentials.json")

// 参数错误和服务端冲突使用不同退出码，方便脚本决定是否重新读取。
function fail(message, exitCode = 2) {
  throw Object.assign(new Error(message), { exitCode })
}

function readStoredToken(baseUrl) {
  if (!existsSync(CRED_FILE)) return undefined
  try {
    const all = JSON.parse(readFileSync(CRED_FILE, "utf8"))
    return all?.[baseUrl]
  } catch {
    return undefined
  }
}

function writeStoredToken(baseUrl, token) {
  mkdirSync(CRED_DIR, { recursive: true })
  const all = existsSync(CRED_FILE) ? JSON.parse(readFileSync(CRED_FILE, "utf8")) : {}
  all[baseUrl] = token
  writeFileSync(CRED_FILE, JSON.stringify(all, null, 2), { mode: 0o600 })
}

const TOOL_CATALOG = [
  { name: "canvas_describe", description: "读取画布版本和节点摘要" },
  { name: "canvas_search", description: "按标题和类型分页查找节点" },
  { name: "canvas_get_types", description: "读取节点类型、端口和字段规则" },
  { name: "canvas_get_nodes", description: "按 ID 分页读取完整节点与连线" },
  { name: "canvas_get_edges", description: "读取全部连线" },
  { name: "canvas_validate", description: "检查连线、模型参数与引用合法性" },
  { name: "canvas_layout", description: "按方向排列指定节点，可跳过人工移动节点" },
  { name: "canvas_apply", description: "原子提交批量节点、连线与布局命令，支持 dryRun" },
  { name: "node_get_tools", description: "按节点实例和权限发现可用函数" },
  { name: "node_call", description: "调用节点读写函数" },
  { name: "asset_list", description: "列出项目素材" },
  { name: "asset_get", description: "读取单个素材详情" },
  { name: "asset_import", description: "上传本地媒体文件到项目素材库" },
  { name: "asset_attach", description: "将已有素材放入画布" },
  { name: "skill_list", description: "列出组织技巧目录" },
  { name: "skill_read", description: "读取技巧全文" },
  { name: "model_list", description: "查询当前可用图片/视频/对话模型能力" },
]

// 读取命令文件或标准输入，写入始终要求明确项目和版本。
async function main() {
  const { values, positionals: [group, action, target, method] } = parseArgs({ allowPositionals: true, options: {
    project: { type: "string" }, file: { type: "string" }, json: { type: "boolean" },
    "dry-run": { type: "boolean" }, type: { type: "string" }, query: { type: "string" },
    offset: { type: "string" }, title: { type: "string" }, prompt: { type: "string" },
    content: { type: "string" }, "asset-id": { type: "string" }, x: { type: "string" },
    y: { type: "string" }, nodes: { type: "string" }, direction: { type: "string" },
    "command-id": { type: "string" }, "base-version": { type: "string" },
  } })
  const path = ".opentv/project.json"
  const config = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {}
  const baseUrl = process.env.OPENTV_BASE_URL || config.baseUrl
  if (!baseUrl) fail("请指定 OPENTV_BASE_URL")

  if (group === "login") {
    const rl = createInterface({ input: process.stdin, output: process.stderr })
    const input = (await rl.question("请输入项目访问令牌: ")).trim()
    rl.close()
    if (!input) fail("令牌不能为空", 3)
    writeStoredToken(baseUrl, input)
    return { ok: true, baseUrl, stored: CRED_FILE }
  }
  if (group === "use" && action) {
    mkdirSync(".opentv", { recursive: true })
    writeFileSync(path, JSON.stringify({ baseUrl, projectId: action }))
    return { projectId: action, baseUrl }
  }
  if (group === "tools" && action === "list") return { tools: TOOL_CATALOG }
  if (group === "tools" && action === "describe" && target) {
    const found = TOOL_CATALOG.find(t => t.name === target)
    if (!found) fail("未知工具: " + target, 4)
    return found
  }

  const projectId = values.project || process.env.OPENTV_PROJECT_ID || config.projectId
  const token = process.env.OPENTV_TOKEN || readStoredToken(baseUrl)
  if (!projectId || (!values.project && !process.env.OPENTV_PROJECT_ID && config.baseUrl !== baseUrl)) fail("请指定当前站点的项目")
  if (!token) fail("请设置 OPENTV_TOKEN 或先运行 opentv login", 3)

  if (group === "mcp") {
    const serverPath = join(dirname(fileURLToPath(import.meta.url)), "..", "mcp", "server.mjs")
    const child = spawn(process.execPath, [serverPath, "--project", projectId], {
      stdio: "inherit",
      env: { ...process.env, OPENTV_BASE_URL: baseUrl, OPENTV_PROJECT_ID: projectId, OPENTV_TOKEN: token },
    })
    await new Promise((resolve, reject) => {
      child.on("exit", code => code === 0 ? resolve() : reject(Object.assign(new Error("MCP 服务退出"), { exitCode: code ?? 1 })))
      child.on("error", reject)
    })
    return null
  }

  const client = { baseUrl, token, projectId }
  const nextCommandId = () => values["command-id"] || ("cli-" + crypto.randomUUID())

  if (group === "models" && action === "list") return canvasRequest(client, undefined, false, { resource: "models" })
  if (group === "assets" && action === "import" && target) {
    const mime = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
      ".mp4": "video/mp4", ".mov": "video/quicktime", ".mp3": "audio/mpeg", ".wav": "audio/wav" }[extname(target).toLowerCase()]
    if (!mime || values["dry-run"]) fail("文件格式不支持或请求了上传预览")
    const form = new FormData()
    form.set("file", new Blob([readFileSync(target)], { type: mime }), basename(target))
    return canvasRequest(client, form, false, { resource: "assets" })
  }
  if (["assets", "skills"].includes(group) && action === "list") return canvasRequest(client, undefined, false, { resource: group })
  if (["assets", "skills"].includes(group) && action === "get" && target) {
    return canvasRequest(client, undefined, false, { resource: group, id: target })
  }
  if (group === "nodes" && ["tools", "call"].includes(action)) {
    if (!target || (action === "call" && !method)) fail("请指定节点和函数")
    const args = values.file ? JSON.parse(readFileSync(values.file === "-" ? 0 : values.file, "utf8")) : {}
    return callNode(client, target, method, args, values["dry-run"])
  }
  if (group === "canvas" && action === "validate") return canvasRequest(client, undefined, false, { resource: "validate" })
  if (group === "canvas" && action === "search") {
    return canvasRequest(client, undefined, false, {
      resource: "search",
      ...(values.query ? { q: values.query } : {}),
      ...(values.type ? { type: values.type } : {}),
      ...(values.offset ? { offset: values.offset } : {}),
    })
  }
  if (group === "canvas" && action === "apply") {
    if (!values.file) fail("请指定 --file 文件名或 -")
    const batch = JSON.parse(readFileSync(values.file === "-" ? 0 : values.file, "utf8"))
    return canvasRequest(client, batch, values["dry-run"])
  }

  // 快捷写入命令自动读取最新 version（或使用显式 --base-version）并编译为标准批量命令。
  const { graph, version, userId, scopes, projectName, link } = await canvasRequest(client)
  const baseVersion = values["base-version"] !== undefined ? (values["base-version"] || null) : version

  if (group === "nodes" && action === "create") {
    if (!values.type || !["text", "image", "video"].includes(values.type)) fail("请指定 --type text|image|video")
    const fields = {}
    if (values.title !== undefined) fields.title = values.title
    if (values.prompt !== undefined) fields.prompt = values.prompt
    if (values.content !== undefined) fields.content = values.content
    const pos = values.x !== undefined && values.y !== undefined ? { x: Number(values.x), y: Number(values.y) } : undefined
    return canvasRequest(client, {
      commandId: nextCommandId(), baseVersion,
      operations: [{ op: "create_node", ref: "node", type: values.type, ...(values["asset-id"] ? { assetId: values["asset-id"] } : {}),
        fields, ...(pos ? { position: pos } : {}) }],
    }, values["dry-run"])
  }
  if (group === "nodes" && action === "move" && target) {
    if (values.x === undefined || values.y === undefined) fail("请指定 --x 和 --y")
    return canvasRequest(client, {
      commandId: nextCommandId(), baseVersion,
      operations: [{ op: "move_node", id: target, position: { x: Number(values.x), y: Number(values.y) } }],
    }, values["dry-run"])
  }
  if (group === "nodes" && action === "delete" && target) {
    return canvasRequest(client, {
      commandId: nextCommandId(), baseVersion,
      operations: [{ op: "delete_node", id: target }],
    }, values["dry-run"])
  }
  if (group === "connect" && action && target) {
    return canvasRequest(client, {
      commandId: nextCommandId(), baseVersion,
      operations: [{ op: "connect", source: action, target }],
    }, values["dry-run"])
  }
  if (group === "canvas" && action === "layout") {
    const ids = (values.nodes ?? "").split(",").map(s => s.trim()).filter(Boolean)
    if (!ids.length) fail("请指定 --nodes id1,id2")
    const direction = values.direction === "TB" ? "TB" : "LR"
    return canvasRequest(client, {
      commandId: nextCommandId(), baseVersion,
      operations: [{ op: "layout", nodes: ids, direction }],
    }, values["dry-run"])
  }
  if (group === "tools" && action === "call" && target) {
    const args = values.file ? JSON.parse(readFileSync(values.file === "-" ? 0 : values.file, "utf8")) : {}
    if (target === "canvas_validate") return canvasRequest(client, undefined, false, { resource: "validate" })
    if (target === "model_list") return canvasRequest(client, undefined, false, { resource: "models" })
    if (target === "canvas_apply") return canvasRequest(client, args, values["dry-run"])
    if (target === "node_get_tools") return callNode(client, args.id)
    if (target === "node_call") return callNode(client, args.id, args.name, args.args, values["dry-run"])
    fail("该工具请使用对应子命令或 MCP 调用", 2)
  }

  if (group === "whoami") return { userId, projectId, projectName, link, scopes }
  if (group === "canvas" && action === "describe") return { projectId, projectName, link, version, graph }
  if (group === "nodes" && action === "list") return { version, nodes: graph.nodes.filter(n => !values.type || n.type === values.type) }
  if (group === "edges" && action === "list") return { version, edges: graph.edges }
  if (group === "nodes" && action === "get") {
    const node = graph.nodes.find(n => n.id === target)
    if (!node) fail("节点不存在", 4)
    return { version, node }
  }
  fail("支持 login、whoami、use、mcp、canvas describe/search/validate/layout/apply、nodes list/get/create/move/delete/tools/call、connect、edges list、assets/skills/models/tools")
}

try {
  const output = await main()
  if (output !== null) console.log(JSON.stringify(output))
} catch (error) {
  console.error(JSON.stringify(error.result ?? { error: error.message }))
  process.exitCode = error.exitCode ?? (error.code === "ENOENT" || error instanceof SyntaxError || error.code?.startsWith("ERR_PARSE_ARGS") ? 2 : 6)
}
