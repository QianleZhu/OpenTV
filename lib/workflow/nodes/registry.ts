// 节点注册表:引擎与目录的唯一来源。
// 新节点:按 node-spec.ts 的规范写一个文件,在这里登记一行。

import type { WorkflowNodeDefinition } from "../node-spec"
import { inspirationInputNode } from "./inspiration-input"
import { contentInputNode } from "./content-input"
import { assetImageNode, assetAudioNode, assetVideoNode } from "./asset-ref"
import { publishNode } from "./publish"
import { scriptNode } from "./script"
import { generateImageNode } from "./generate-image"
import { generateVideoFramesNode } from "./generate-video-frames"
import { generateVideoReferenceNode } from "./generate-video-reference"
import { ttsNode } from "./tts"
import { extractNode } from "./extract"
import { compileFilmPromptNode } from "./compile-film-prompt"
import { filterNode } from "./filter"
import { composeNode } from "./compose"
import {
  aggregateImageNode,
  aggregateAudioNode,
  aggregateVideoNode,
} from "./aggregate"
import { resolveRefsNode } from "./resolve-refs"
import { previewImageNode, previewVideoNode } from "./preview"
import { interfaceNode } from "./interface"
import { agentNode } from "./agent"

export const WORKFLOW_NODES: WorkflowNodeDefinition[] = [
  // 结构节点:图的起点与终点
  inspirationInputNode,
  contentInputNode,
  // 引用素材:三个显式来源节点(图片/音频/视频),从素材库选素材喂进管线
  assetImageNode,
  assetAudioNode,
  assetVideoNode,
  publishNode,
  // 功能节点(固定库):稳定、可观测的标准能力
  scriptNode,
  generateImageNode,
  generateVideoFramesNode,
  generateVideoReferenceNode,
  ttsNode,
  extractNode,
  // 微电影专用:结构化字段 → 一条 Seedance 定稿提示词(videoPrompt 自动编译,不再手填)
  compileFilmPromptNode,
  filterNode,
  composeNode,
  // 预览:在画布上直接看图 / 播视频(按原始比例)
  previewImageNode,
  previewVideoNode,
  // 媒体聚合:多个标量媒体 → 一个数组端口(喂给参考图生视频等多输入节点)
  aggregateImageNode,
  aggregateAudioNode,
  aggregateVideoNode,
  // 引用解析:通用名字 JOIN(内容文档是对应关系的唯一事实源;多个名录链式串联)
  resolveRefsNode,
  // 扩展节点(逃生口):在固定库之上保留无限扩展性
  interfaceNode,
  agentNode,
]

export const nodeByType = new Map(WORKFLOW_NODES.map((node) => [node.type, node]))

export function getWorkflowNode(type: string): WorkflowNodeDefinition | undefined {
  return nodeByType.get(type)
}
