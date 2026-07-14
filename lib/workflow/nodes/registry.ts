// 节点注册表:引擎与目录的唯一来源。
// 新节点:按 node-spec.ts 的规范写一个文件,在这里登记一行。

import type { WorkflowNodeDefinition } from "../node-spec"
import { inspirationInputNode } from "./inspiration-input"
import { contentInputNode } from "./content-input"
import { assetInputNode } from "./asset-input"
import { publishNode } from "./publish"
import { scriptNode } from "./script"
import { generateImageNode } from "./generate-image"
import { generateVideoNode } from "./generate-video"
import { ttsNode } from "./tts"
import { extractNode } from "./extract"
import { filterNode } from "./filter"
import { composeNode } from "./compose"
import { interfaceNode } from "./interface"
import { agentNode } from "./agent"

export const WORKFLOW_NODES: WorkflowNodeDefinition[] = [
  // 结构节点:图的起点与终点
  inspirationInputNode,
  contentInputNode,
  assetInputNode,
  publishNode,
  // 功能节点(固定库):稳定、可观测的标准能力
  scriptNode,
  generateImageNode,
  generateVideoNode,
  ttsNode,
  extractNode,
  filterNode,
  composeNode,
  // 扩展节点(逃生口):在固定库之上保留无限扩展性
  interfaceNode,
  agentNode,
]

export const nodeByType = new Map(WORKFLOW_NODES.map((node) => [node.type, node]))

export function getWorkflowNode(type: string): WorkflowNodeDefinition | undefined {
  return nodeByType.get(type)
}
