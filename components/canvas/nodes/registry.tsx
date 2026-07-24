"use client"

// 画布节点注册表:新节点 = 加一个组件 + 在这里登记一行。
// nodeTypes 给 React Flow;NODE_CATALOG 给「添加节点」菜单(type/label/icon/一句话/默认 data)。
// 已有:文本 / 图片 / 视频 / 音频;脚本 / 分镜图等后续加入。

import type { EdgeTypes, NodeTypes } from "@xyflow/react"
import { FileText, Image as ImageIcon, Music, Video, type LucideIcon } from "lucide-react"
import { TextNode } from "./text-node"
import { ImageNode, VideoNode, AudioNode } from "./media-node"
import { FlowEdge } from "../edges/flow-edge"

export const nodeTypes: NodeTypes = {
  text: TextNode,
  image: ImageNode,
  video: VideoNode,
  audio: AudioNode,
}

export const edgeTypes: EdgeTypes = {
  flow: FlowEdge,
}

export type NodeCatalogItem = {
  type: string
  label: string
  icon: LucideIcon
  description: string
  defaultData: Record<string, unknown>
  /// 生成型节点(AI 生图/生视频/生音频)尚未接后端,菜单里灰显占位;上传的媒体走「上传」入口,不在此
  comingSoon?: boolean
}

/// 「添加节点」区:文本已可用;图片/视频/音频是 AI 生成节点(即将开放)。
/// 注意:上传本地媒体不走这里,走「上传」功能(自动识别 → 建对应展示节点);展示用的 image/video/audio 组件仍在 nodeTypes 里。
export const NODE_CATALOG: NodeCatalogItem[] = [
  {
    type: "text",
    label: "文本",
    icon: FileText,
    description: "剧本 / 文案 / 灵感",
    defaultData: { title: "", content: "" },
  },
  {
    type: "image",
    label: "图片",
    icon: ImageIcon,
    description: "AI 生图",
    defaultData: { title: "" },
    comingSoon: true,
  },
  {
    type: "video",
    label: "视频",
    icon: Video,
    description: "AI 生视频",
    defaultData: { title: "" },
    comingSoon: true,
  },
  {
    type: "audio",
    label: "音频",
    icon: Music,
    description: "AI 生音频",
    defaultData: { title: "" },
    comingSoon: true,
  },
]
