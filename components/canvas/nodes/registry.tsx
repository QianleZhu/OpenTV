"use client"

// 画布节点注册表:新节点 = 加一个组件 + 在这里登记一行。
// nodeTypes 给 React Flow;NODE_CATALOG 给「添加节点」菜单(type/label/icon/一句话/默认 data)。
// 已有:文本 / 图片 / 视频 / 音频;脚本 / 分镜图等后续加入。

import type { NodeTypes } from "@xyflow/react"
import { FileText, Image as ImageIcon, Music, Video, type LucideIcon } from "lucide-react"
import { TextNode } from "./text-node"
import { ImageNode, VideoNode, AudioNode } from "./media-node"

export const nodeTypes: NodeTypes = {
  text: TextNode,
  image: ImageNode,
  video: VideoNode,
  audio: AudioNode,
}

export type NodeCatalogItem = {
  type: string
  label: string
  icon: LucideIcon
  description: string
  defaultData: Record<string, unknown>
}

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
    description: "上传图片,后续可打光 / 扩图",
    defaultData: { title: "" },
  },
  {
    type: "video",
    label: "视频",
    icon: Video,
    description: "上传视频,后续可剪辑 / 高清",
    defaultData: { title: "" },
  },
  {
    type: "audio",
    label: "音频",
    icon: Music,
    description: "上传音频,后续可降噪 / 转写",
    defaultData: { title: "" },
  },
]
