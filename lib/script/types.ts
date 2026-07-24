// 脚本节点的核心数据类型(跨 客户端节点/工作台/服务端生成 共用,故独立于 "use client" 组件)。

export type AssetKind = "character" | "scene" | "prop"

/// 资产:人物 / 场景 / 道具。name 是规范名(镜头描述里逐字引用 + 高亮),后续据此生成定妆/场景图。
export type ScriptAsset = {
  id: string
  kind: AssetKind
  name: string
  description?: string
  imageUrl?: string // 阶段2 生成的定妆/场景图
}

/// 分镜:一条镜头(与工作台表格列对应)。prompt(最终提示词)在阶段3 合成。
export type Shot = {
  id: string
  duration?: number // 秒
  scene?: string // 画面描述
  shotSize?: string // 景别
  mood?: string // 光影氛围
  dialogue?: string // 对白·旁白
  sfx?: string // 音效
  camera?: string // 运镜
  prompt?: string // 最终提示词(阶段3)
}

/// 脚本节点的内部状态(存进 node.data)。
export type ScriptData = {
  story?: string // 剧本 / 故事(接入的文本 or 组合框描述)
  model?: string // 规范模型 ID
  stage?: 1 | 2 | 3 // 三段式进度
  shots?: Shot[]
  assets?: ScriptAsset[]
}
