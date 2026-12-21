import equal from "fast-deep-equal"
import type { Edge, Node } from "@xyflow/react"
import { mergeFields, EditConflict } from "./merge-fields"
import { mergeGraph, persistent, type Graph, type Delta, type Changes } from "./delta"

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
    const data = mergeFields(item.id, before.data!, local.data!, current.data!,
      [["model", "duration", "aspectRatio", "resolution"]])
    const merged = mergeFields(item.id, before, { ...local, data: before.data }, current)
    upsert.push({ ...merged, data })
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
