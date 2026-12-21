import {
  MODEL_REGISTRY,
  imageResolutions,
  resolveImageSelection,
  resolveVideoSelection,
  videoAspectRatios,
  videoDurationRange,
  videoMaxRefImages,
  videoQualities,
  videoReferenceLimits,
} from "@/lib/ai/model-registry"
import { handwrittenRefTokens } from "@/lib/script/refs"
import type { Graph } from "./delta"
import { NODE_PORTS } from "./ports"

export type ValidationIssue = {
  level: "error" | "warning"
  nodeId?: string
  edgeId?: string
  message: string
}

// 统一校验画布连线、端口、模型约束与手写引用编号，供 CLI / MCP / 内置 Agent 共用。
export function validateCanvasGraph(graph: Graph) {
  const issues: ValidationIssue[] = []
  const byId = new Map(graph.nodes.map(n => [n.id, n]))

  for (const edge of graph.edges) {
    const source = byId.get(edge.source)
    const target = byId.get(edge.target)
    if (!source || !target) {
      issues.push({ level: "error", edgeId: edge.id, message: `连线 ${edge.id} 的端点不存在` })
      continue
    }
    const outPort = NODE_PORTS[source.type ?? ""]?.out
    const inPorts = NODE_PORTS[target.type ?? ""]?.in
    if (!outPort || !inPorts?.includes(outPort)) {
      issues.push({ level: "error", edgeId: edge.id, message: `连线 ${edge.id} 的端口不兼容（${source.type} → ${target.type}）` })
    }
  }

  for (const node of graph.nodes) {
    if (node.parentId && !byId.has(node.parentId)) {
      issues.push({ level: "error", nodeId: node.id, message: `节点 ${node.id} 指向不存在的父组 ${node.parentId}` })
    }
    const data = (node.data ?? {}) as Record<string, unknown>
    const prompt = typeof data.prompt === "string" ? data.prompt : ""
    const badTokens = handwrittenRefTokens(prompt)
    if (badTokens.length) {
      issues.push({
        level: "warning",
        nodeId: node.id,
        message: `提示词包含手写引用编号 ${badTokens.join("、")}，请改用 @节点名`,
      })
    }
    if (node.type === "image") {
      const model = resolveImageSelection(
        typeof data.model === "string" ? data.model : undefined,
        typeof data.resolution === "string" ? data.resolution : undefined,
      )
      if (typeof data.resolution === "string" && !imageResolutions(model).includes(data.resolution)) {
        issues.push({ level: "error", nodeId: node.id, message: `图片模型 ${model} 不支持分辨率 ${data.resolution}` })
      }
    }
    if (node.type === "video") {
      const model = resolveVideoSelection(
        typeof data.model === "string" ? data.model : undefined,
        typeof data.quality === "string" ? data.quality : undefined,
      )
      const [minDur, maxDur] = videoDurationRange(model)
      if (typeof data.duration === "number" && (data.duration < minDur || data.duration > maxDur)) {
        issues.push({ level: "error", nodeId: node.id, message: `视频时长 ${data.duration}s 超出 ${model} 范围（${minDur}-${maxDur}s）` })
      }
      if (typeof data.aspectRatio === "string" && !videoAspectRatios(model).includes(data.aspectRatio)) {
        issues.push({ level: "error", nodeId: node.id, message: `视频模型 ${model} 不支持画幅 ${data.aspectRatio}` })
      }
      if (typeof data.quality === "string" && !videoQualities(model).includes(data.quality)) {
        issues.push({ level: "error", nodeId: node.id, message: `视频模型 ${model} 不支持画质 ${data.quality}` })
      }
      const imageEdges = graph.edges.filter(e => e.target === node.id && NODE_PORTS[byId.get(e.source)?.type ?? ""]?.out === "image")
      const maxRefs = videoMaxRefImages(model)
      if (imageEdges.length > maxRefs) {
        issues.push({ level: "error", nodeId: node.id, message: `视频节点参考图数量（${imageEdges.length}）超过模型上限（${maxRefs}）` })
      }
    }
  }

  return { valid: !issues.some(i => i.level === "error"), issues }
}

// 导出模型注册表的实时能力表，避免外部 Skill 或客户端硬编码模型参数。
export function listCanvasModels() {
  return {
    image: MODEL_REGISTRY.filter(m => m.capability === "image").map(m => ({
      id: m.id,
      label: m.label,
      resolutions: imageResolutions(m.id),
      aspectRatios: ["1:1", "16:9", "9:16"],
    })),
    video: MODEL_REGISTRY.filter(m => m.capability === "video").map(m => ({
      id: m.id,
      label: m.label,
      durationRange: videoDurationRange(m.id),
      aspectRatios: videoAspectRatios(m.id),
      qualities: videoQualities(m.id),
      referenceLimits: videoReferenceLimits(m.id),
    })),
    chat: MODEL_REGISTRY.filter(m => m.capability === "chat").map(m => ({
      id: m.id,
      label: m.label,
      vision: Boolean(m.vision),
      webSearch: Boolean(m.webSearch),
    })),
  }
}
