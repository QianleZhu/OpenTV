"use client"

// 画布节点注册表:新节点 = 加一个组件 + 在这里登记一行(与旧 workflow 的节点注册表同范式)。
// nodeTypes 给 React Flow;NODE_CATALOG 给「添加节点」菜单(type/label/icon/一句话/默认 data)。
// 节点一个一个开发:目前只有文本节点;脚本 / 分镜图 / 视频节点后续加入。

import type { NodeTypes } from "@xyflow/react"
import { FileText, type LucideIcon } from "lucide-react"
import { TextNode } from "./text-node"

export const nodeTypes: NodeTypes = {
  text: TextNode,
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
]
