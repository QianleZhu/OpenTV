// 关键帧抽取(基础设施)—— 类型定义。
// 设计文档:docs/specs/2026-07-28-keyframe-extraction.md

/// 候选帧:密集抽取阶段的产物(带感知指纹与锐度,供采样阶段决策)
export type KeyframeCandidate = {
  /// JPEG 图像数据
  buffer: Buffer
  /// 在视频中的时间点(秒)
  timestampSec: number
  /// dHash 感知指纹(64 bit,8 字节):两帧的视觉差异 = 指纹的汉明距离
  hash: Uint8Array
  /// 锐度(拉普拉斯方差):运动模糊帧数值低,用于过滤糊帧
  sharpness: number
}

/// 最终选出的关键帧
export type Keyframe = {
  buffer: Buffer
  timestampSec: number
}

export type ExtractOptions = {
  /// 目标帧数(实际可能更少:画面几乎静止时不硬凑,见 minHamming)
  count?: number
  /// 候选帧密度(帧/秒)。2 → 10s 视频约 20 张候选;越高越准也越慢
  candidateFps?: number
  /// 候选帧最大宽度(px):只用于指纹/选帧的中间图,不影响原视频
  maxWidth?: number
  /// 早停阈值:新帧与已选帧集合的最小汉明距离低于此值(64 bit 中),说明
  /// 剩余画面与已选高度相似,停止凑数。0 = 不早停
  minHamming?: number
}

export const DEFAULT_OPTIONS: Required<ExtractOptions> = {
  count: 4,
  candidateFps: 2,
  maxWidth: 640,
  minHamming: 5,
}
