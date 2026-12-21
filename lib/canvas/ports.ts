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

