import equal from "fast-deep-equal"
import type { Edge, Node } from "@xyflow/react"
import {
  imageResolutions,
  resolveImageSelection,
  resolveVideoSelection,
  videoAspectRatios,
  videoDurationRange,
  videoQualities,
} from "@/lib/ai/model-registry"
import { mergeFields, EditConflict } from "./merge-fields"
import { mergeGraph, persistent, type Graph, type Delta, type Changes } from "./delta"

const MODEL_GROUP = ["model", "duration", "aspectRatio", "resolution", "quality"] as const

// 合并后的模型与画幅/时长/分辨率组合若不兼容，立即报告冲突，避免落库非法配置。
function validateMergedNode(node: Node, before: Node, current: Node) {
  const data = (node.data ?? {}) as Record<string, unknown>
  const touched = MODEL_GROUP.some(key => !equal(before.data?.[key], data[key]))
  if (!touched) return
  if (node.type === "image") {
    const model = resolveImageSelection(typeof data.model === "string" ? data.model : undefined,
      typeof data.resolution === "string" ? data.resolution : undefined)
    if (typeof data.resolution === "string" && !imageResolutions(model).includes(data.resolution)) {
      throw new EditConflict(node.id, "模型参数", current)
    }
  } else if (node.type === "video") {
    const model = resolveVideoSelection(typeof data.model === "string" ? data.model : undefined,
      typeof data.quality === "string" ? data.quality : undefined)
    const [minDur, maxDur] = videoDurationRange(model)
    if (typeof data.duration === "number" && (data.duration < minDur || data.duration > maxDur)) {
      throw new EditConflict(node.id, "模型参数", current)
    }
    if (typeof data.aspectRatio === "string" && !videoAspectRatios(model).includes(data.aspectRatio)) {
      throw new EditConflict(node.id, "模型参数", current)
    }
    if (typeof data.quality === "string" && !videoQualities(model).includes(data.quality)) {
      throw new EditConflict(node.id, "模型参数", current)
    }
  }
}

// 草稿只保存涉及的旧记录，删除节点时也保留原有连线依据。
export function baseline(graph: Graph, change: Delta): Graph {
  const nodes = new Set([...change.nodes.remove, ...change.nodes.upsert.map(n => n.id)])
  const edges = new Set([...change.edges.remove, ...change.edges.upsert.map(e => e.id)])
  const removed = new Set(change.nodes.remove)
  return {
    nodes: graph.nodes.filter(n => nodes.has(n.id)).map(persistent),
    edges: graph.edges.filter(e => edges.has(e.id) || removed.has(e.source) || removed.has(e.target)).map(persistent),
  }
}

// 新增、删除按记录判断，已存在的节点按字段组合并。
function replay<T extends Node | Edge>(base: T[], change: Changes<T>, remote: T[], node: boolean): Changes<T> {
  const old = new Map(base.map(item => [item.id, persistent(item)]))
  const latest = new Map(remote.map(item => [item.id, persistent(item)]))
  const remove = change.remove.filter(id => {
    if (!latest.has(id)) return false
    if (!equal(old.get(id), latest.get(id))) throw new EditConflict(id, "删除", latest.get(id))
    return true
  })
  const upsert: T[] = []
  for (const item of change.upsert) {
    const local = persistent(item)
    const before = old.get(item.id)
    const current = latest.get(item.id)
    if (equal(current, local) || equal(before, local)) continue
    if (!before && !current) {
      upsert.push(local)
      continue
    }
    if (!before || !current) throw new EditConflict(item.id, "记录", current)
    if (!node) {
      upsert.push(mergeFields(item.id, before, local, current, [["source", "target", "sourceHandle", "targetHandle"]]))
      continue
    }
    const data = mergeFields(item.id, before.data!, local.data!, current.data!, [[...MODEL_GROUP]])
    const merged = mergeFields(item.id, before, { ...local, data: before.data }, current)
    const next = { ...merged, data } as Node
    validateMergedNode(next, before as Node, current as Node)
    upsert.push(next as T)
  }
  return { remove, upsert, order: change.order }
}

// 结构修改整体校验，不能在重放时悄悄删掉其他人刚新增的连线。
export function rebase(base: Graph, change: Delta, remote: Graph) {
  const removed = new Set(change.nodes.remove)
  const known = new Set(base.edges.map(e => e.id))
  for (const edge of remote.edges) {
    if ((removed.has(edge.source) || removed.has(edge.target)) && !known.has(edge.id)) {
      throw new EditConflict(edge.id, "新增连线", edge)
    }
  }
  const result = {
    nodes: replay(base.nodes, change.nodes, remote.nodes, true),
    edges: replay(base.edges, change.edges, remote.edges, false),
  }
  const graph = mergeGraph(remote, result)
  const ids = new Set(graph.nodes.map(n => n.id))
  for (const n of graph.nodes) {
    if (n.parentId && !ids.has(n.parentId)) throw new EditConflict(n.id, "父节点", n)
  }
  return { graph, change: result }
}
