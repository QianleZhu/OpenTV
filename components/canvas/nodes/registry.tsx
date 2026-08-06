"use client"

// 画布节点注册表:新节点 = 加一个组件 + 在这里登记一行。
// nodeTypes 给 React Flow;NODE_CATALOG 给「添加节点」菜单(type/label/icon/一句话/默认 data)。
// 已有:文本 / 图片 / 视频 / 音频;脚本 / 分镜图等后续加入。

import type { EdgeTypes, NodeTypes } from "@xyflow/react"
import { FileText, Image as ImageIcon, Music, ScanText, ScrollText, Video, type LucideIcon } from "lucide-react"
import { TextNode } from "./text-node"
import { ScriptNode } from "./script-node"
import { ImageNode, VideoNode, AudioNode } from "./media-node"
import { VideoScriptNode } from "./video-script-node"
import { GroupShellNode } from "./group-nodes"
import { FlowEdge } from "../edges/flow-edge"

export const nodeTypes: NodeTypes = {
  text: TextNode,
  script: ScriptNode,
  image: ImageNode,
  video: VideoNode,
  audio: AudioNode,
  videoScript: VideoScriptNode,
  // 组 = 批量执行的壳(父节点);组里的实体就是统一的 图片/视频 节点(带绑定 data)
  shotGroup: GroupShellNode,
  assetGroup: GroupShellNode,
  // 旧类型别名(历史画布兼容):分镜视频=视频节点、资产图/分镜图=图片节点,同一组件按 data 绑定取数
  assetImage: ImageNode,
  shotFrame: ImageNode,
  shotVideo: VideoNode,
}

export const edgeTypes: EdgeTypes = {
  flow: FlowEdge,
}

/// 端口数据类型:连线合法性按类型判定(文本节点出 text,脚本节点入需要 text)。
export type PortType = "text" | "image" | "video" | "audio" | "storyboard"

/// 每个节点类型的端口:in = 左侧「入」可接受的类型集合;out = 右侧「出」产出的类型。
/// 画布 isValidConnection 据此拦截:仅当「源的 out」∈「目标的 in」才允许连接。
export const NODE_PORTS: Record<string, { in?: PortType[]; out?: PortType }> = {
  text: { out: "text" }, // 文本节点是源:只出文本,无输入
  script: { in: ["text", "image"], out: "storyboard" }, // 接剧本文本 + 参考图片 → 出分镜脚本
  image: { in: ["text", "image"], out: "image" }, // 生图:文本提示词 + 图片参考
  // 生视频:文本提示词 + 参考图/首尾帧 + 参考音频(接音频节点 → audio_urls,让模型照着这段音乐的节奏出片)
  video: { in: ["text", "image", "audio"], out: "video" },
  audio: { in: ["text"], out: "audio" },
  // 唯一「视频进、文本出」的节点:拆解参考视频的节奏/画面/表现形式,产物可直接当提示词素材
  videoScript: { in: ["video"], out: "text" },
  shotGroup: { in: ["storyboard"] }, // 组壳:仅数据脉络(脚本 → 组)
  assetGroup: { out: "image" }, // 组壳(资产)
  assetImage: { out: "image" }, // 资产图节点:连线 = 被引用(→脚本/分镜图/分镜视频)
  shotFrame: { in: ["image"], out: "image" }, // 分镜图节点:入 = 引用的资产图
  shotVideo: { in: ["image"], out: "video" }, // 分镜视频节点:入 = 引用的资产图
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
    type: "script",
    label: "脚本生成",
    icon: ScrollText,
    description: "剧本 → 分镜脚本",
    defaultData: {},
  },
  {
    type: "image",
    label: "图片",
    icon: ImageIcon,
    description: "AI 生图",
    defaultData: { title: "", prompt: "" },
  },
  {
    type: "video",
    label: "视频",
    icon: Video,
    description: "AI 生视频",
    defaultData: { title: "", prompt: "" },
  },
  {
    type: "videoScript",
    label: "视频拆解",
    icon: ScanText,
    description: "视频 → 节奏/画面/表现形式",
    defaultData: {},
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
