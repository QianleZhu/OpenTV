import { z } from "zod"
import type { Node, Edge } from "@xyflow/react"
import { imageResolutions, modelOptions, videoAspectRatios, videoDurationRange, videoMaxRefImages } from "@/lib/ai/model-registry"
import { NODE_PORTS } from "./ports"
import type { Graph } from "./delta"

// 外部命令只开放独立节点的创作字段，不接受生成结果或分镜绑定。
const id = z.string().min(1)
const position = z.object({ x: z.number(), y: z.number() })
const fields = z.strictObject({
  title: z.string().optional(), prompt: z.string().optional(), content: z.string().optional(),
  model: id.optional(), duration: z.number().int().optional(), aspectRatio: id.optional(),
  resolution: id.optional(), audio: z.boolean().optional(),
})
export const commands = z.strictObject({
  commandId: id, baseVersion: z.iso.datetime().nullable(),
  operations: z.array(z.discriminatedUnion("op", [
    z.strictObject({ op: z.literal("create_node"), ref: id, assetId: id.optional(), type: z.enum(["text", "image", "video"]),
      fields: fields.default({}), position: position.optional() }),
    z.strictObject({ op: z.literal("update_node"), id, fields, expected: z.record(id, z.unknown()).optional() }),
    z.strictObject({ op: z.literal("move_node"), id, position }),
    z.strictObject({ op: z.literal("delete_node"), id }),
    z.strictObject({ op: z.literal("connect"), source: id, target: id }),
    z.strictObject({ op: z.literal("disconnect"), id: id.optional(), source: id.optional(), target: id.optional() }),
    z.strictObject({ op: z.literal("layout"), nodes: z.array(id).min(1), direction: z.enum(["LR", "TB"]),
      skipIds: z.array(id).optional() }),
  ])).min(1),
})

export class CommandError extends Error {
  // 索引对应原始请求中的操作位置。
  constructor(readonly operationIndex: number, message: string, readonly targetId?: string, readonly field?: string) {
    super(message)
  }
}

// 在副本中顺序解析临时引用，整批成功才生成持久化增量。
export function compileCommands(graph: Graph, input: z.infer<typeof commands>,
  assets: { id: string; kind: string; url: string | null }[] = []) {
  const nodes = new Map(graph.nodes.map(n => [n.id, n]))
  const edges = new Map(graph.edges.map(e => [e.id, e]))
  const refs = new Map<string, string>()
  const skipped: string[] = []
  let index = 0
  // 只允许访问当前批次中尚存在的目标。
  function lookup(key: string) {
    const node = nodes.get(key.startsWith("$") ? refs.get(key.slice(1)) ?? "" : key)
    if (!node) throw new CommandError(index, "节点不存在，请重新读取画布")
    return node
  }
  // 绑定节点的数据由分镜记录管理。
  function editable(key: string) {
    const node = lookup(key)
    if (!["text", "image", "video"].includes(node.type ?? "") || node.data.scriptNodeId || node.parentId) {
      throw new CommandError(index, "只能编辑独立文本、图片或视频节点")
    }
    return node
  }
  for (const op of input.operations) {
    if (op.op === "create_node" || op.op === "update_node") {
      const node: Node = op.op === "create_node"
        ? { id: crypto.randomUUID(), type: op.type, data: {}, position: op.position ?? { x: nodes.size * 400, y: 0 } }
        : editable(op.id)
      if (op.op === "create_node") {
        if (refs.has(op.ref)) throw new CommandError(index, "临时引用重复")
        if (op.assetId) {
          const asset = assets.find(a => a.id === op.assetId)
          if (!asset?.url || asset.kind !== op.type) throw new CommandError(index, "项目素材不存在或类型不匹配")
          node.data = { uploaded: true, url: asset.url }
        }
        refs.set(op.ref, node.id)
      } else if (op.expected) {
        for (const [key, value] of Object.entries(op.expected)) {
          if (node.data[key] !== value) throw new CommandError(index, "字段已更新，请重新读取节点", node.id, key)
        }
      }
      const data = { ...node.data, ...op.fields }
      const allowed = node.type === "text" ? ["title", "content"]
        : ["title", "prompt", "model", "aspectRatio", ...(node.type === "image" ? ["resolution"] : ["duration", "audio"])]
      if (Object.keys(op.fields).some(key => !allowed.includes(key))) throw new CommandError(index, "节点不支持该字段")
      if (op.fields.content !== undefined) {
        // 文本节点使用 HTML 存储，外部输入只按纯文本解释。
        data.content = "<p>" + op.fields.content.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;").replaceAll("\n", "<br/>") + "</p>"
      }
      if (data.model && !modelOptions(node.type === "image" ? "image" : "video").some(m => m.value === data.model)) {
        throw new CommandError(index, "模型与节点不匹配")
      }
      const ratios = node.type === "video" ? videoAspectRatios(data.model) : ["1:1", "16:9", "9:16"]
      if (data.aspectRatio && !ratios.includes(data.aspectRatio)) throw new CommandError(index, "模型不支持该画幅")
      const [min, max] = videoDurationRange(data.model)
      if (data.duration !== undefined && (data.duration < min || data.duration > max)) throw new CommandError(index, "时长超出模型范围")
      if (data.resolution && !imageResolutions(data.model).includes(data.resolution)) throw new CommandError(index, "不支持该分辨率")
      nodes.set(node.id, { ...node, data })
    } else if (op.op === "connect") {
      const source = lookup(op.source)
      const target = editable(op.target)
      const port = NODE_PORTS[source.type ?? ""]?.out
      if (!port || source === target || !NODE_PORTS[target.type ?? ""]?.in?.includes(port)) {
        throw new CommandError(index, "节点端口不兼容")
      }
      if ([...edges.values()].some(e => e.source === source.id && e.target === target.id)) throw new CommandError(index, "连线已存在")
      if (target.type === "video" && port === "image") {
        const count = [...edges.values()].filter(e => e.target === target.id && NODE_PORTS[nodes.get(e.source)?.type ?? ""]?.out === "image").length
        if (count >= videoMaxRefImages(target.data.model)) throw new CommandError(index, "参考图超过模型上限")
      }
      const id = crypto.randomUUID()
      edges.set(id, { id, type: "flow", source: source.id, target: target.id })
    } else if (op.op === "disconnect") {
      if (op.id) {
        if (!edges.has(op.id)) throw new CommandError(index, "连线不存在")
        edges.delete(op.id)
      } else if (op.source && op.target) {
        const sourceId = lookup(op.source).id
        const targetId = lookup(op.target).id
        const targetEdge = [...edges.values()].find(e => e.source === sourceId && e.target === targetId)
        if (!targetEdge) throw new CommandError(index, "连线不存在")
        edges.delete(targetEdge.id)
      } else {
        throw new CommandError(index, "删除连线需提供 id 或 source+target")
      }
    } else if (op.op === "layout") {
      const skip = new Set(op.skipIds ?? [])
      op.nodes.forEach((key, i) => {
        const node = editable(key)
        if (skip.has(node.id)) {
          skipped.push(node.id)
          return
        }
        nodes.set(node.id, { ...node, position: op.direction === "LR" ? { x: i * 440, y: 0 } : { x: 0, y: i * 480 } })
      })
    } else {
      const node = editable(op.id)
      if (op.op === "move_node") nodes.set(node.id, { ...node, position: op.position })
      else {
        nodes.delete(node.id)
        for (const e of edges.values()) if (e.source === node.id || e.target === node.id) edges.delete(e.id)
      }
    }
    index++
  }
  // 未修改的记录保持引用，避免把整张图加入命令。
  function diff<T extends Node | Edge>(before: T[], after: Map<string, T>) {
    const original = new Set(before)
    return { upsert: [...after.values()].filter(item => !original.has(item)),
      remove: before.filter(item => !after.has(item.id)).map(item => item.id) }
  }
  return { refs: Object.fromEntries(refs), skipped, nodes: diff(graph.nodes, nodes), edges: diff(graph.edges, edges) }
}
