import type { PortType, WorkflowNodeDefinition } from "../node-spec"

/// 运行触发时,各素材节点选中的素材按 nodeId 解析成 {url,kind,assetId} 存进 inputParams 的这个键
/// (见 workflow/run 触发)。与 content_input 的 CONTENT_SLICE_KEY 同一套「跨运行只走输入」范式。
export const ASSET_SLICE_KEY = "__assets"

/// 素材节点识别:引擎/run 触发靠这个集合认出「需要在触发时解析素材」的节点类型。
export const ASSET_NODE_TYPES = ["asset_image", "asset_audio", "asset_video"] as const

const KIND_LABEL: Record<"image" | "audio" | "video", string> = {
  image: "图片",
  audio: "音频",
  video: "视频",
}

/// 引用素材:从素材库选一件某类型素材喂进管线(角色图/角色音/参考视频…),是跨集一致性的锚点。
/// 无输入的来源节点。素材在运行触发时于服务端解析成 URL 塞进 inputParams;execute 只读切片,不碰 DB。
function makeAssetNode(kind: "image" | "audio" | "video"): WorkflowNodeDefinition {
  const label = KIND_LABEL[kind]
  return {
    type: `asset_${kind}`,
    category: "structural",
    label: `素材${label}`,
    description: `从素材库引用一件${label}素材(如角色${label})喂进工作流,是跨集${label}一致性的锚点。`,
    inputs: [],
    outputs: [{ name: kind, type: kind as PortType }],
    configFields: [
      {
        name: "assetId",
        label: `${label}素材`,
        kind: "assetRef",
        assetKind: kind,
        required: true,
        placeholder: `从素材库选择一件${label}`,
      },
      {
        // 提示词名称:这份素材在生成提示词里叫什么(如「萧炎」)。
        // 随输出对象流过聚合,下游(参考图生视频)据此机械生成「萧炎=@图片N」映射行——
        // 语义只在绑定点写一次,换绑/调序自动跟随,不用在 Agent 提示词里硬编码序号。
        name: "label",
        label: "提示词名称",
        kind: "text",
        placeholder: "这份素材在提示词里叫什么,如 萧炎 / 萧炎音色 / 云岚宗",
      },
    ],

    async execute({ config, inputParams, nodeId }) {
      const assetId = typeof config.assetId === "string" ? config.assetId.trim() : ""
      if (!assetId) {
        throw new Error(`素材${label}节点未绑定素材`)
      }
      // 触发运行时已把各素材节点的切片按 nodeId 解析进 inputParams(与 content_input 一致)。
      const map = inputParams[ASSET_SLICE_KEY]
      const slice =
        map && typeof map === "object" && nodeId
          ? (map as Record<string, unknown>)[nodeId]
          : undefined
      if (!slice || typeof slice !== "object" || typeof (slice as { url?: unknown }).url !== "string") {
        throw new Error(`素材${label}未解析(可能已删除),请重新绑定后再运行`)
      }
      const promptLabel = typeof config.label === "string" ? config.label.trim() : ""
      return { [kind]: promptLabel ? { ...slice, label: promptLabel } : slice }
    },
  }
}

export const assetImageNode = makeAssetNode("image")
export const assetAudioNode = makeAssetNode("audio")
export const assetVideoNode = makeAssetNode("video")

const ASSET_TYPE_SET: ReadonlySet<string> = new Set(ASSET_NODE_TYPES)

/// 运行触发时解析素材节点的绑定(纯逻辑,DB 访问由 lookup 注入,便于测试与换库)。
/// 返回按 nodeId 索引的切片(塞进 inputParams[ASSET_SLICE_KEY])+ 无法解析的绑定清单
/// (调用方据此拒绝运行)。未绑定的素材节点跳过——由 execute 在运行时报「未绑定」。
export async function resolveAssetSlices(
  nodes: readonly { id: string; type: string; config?: Record<string, unknown> }[],
  lookup: (assetId: string) => Promise<{ url: string | null; kind: string } | null>,
): Promise<{
  slices: Record<string, { url: string; kind: string; assetId: string }>
  missing: { nodeId: string; assetId: string }[]
}> {
  const slices: Record<string, { url: string; kind: string; assetId: string }> = {}
  const missing: { nodeId: string; assetId: string }[] = []

  for (const node of nodes) {
    if (!ASSET_TYPE_SET.has(node.type)) continue
    const assetId = typeof node.config?.assetId === "string" ? node.config.assetId.trim() : ""
    if (!assetId) continue // 未绑定:跳过,运行到该节点时 execute 报错

    const asset = await lookup(assetId)
    // 查不到或没有 URL(不可用)→ 记为缺失,调用方拒绝运行
    if (!asset || asset.url == null) {
      missing.push({ nodeId: node.id, assetId })
      continue
    }
    slices[node.id] = { url: asset.url, kind: asset.kind, assetId }
  }

  return { slices, missing }
}
