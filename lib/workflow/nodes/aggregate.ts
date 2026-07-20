import type { PortType, WorkflowNodeDefinition } from "../node-spec"

/// 媒体聚合:把多个标量媒体收成一个数组端口(如多张参考图 → image[]),
/// 喂给「参考图生视频」这类允许多输入的节点。扇入规则限制「一个输入端口一条边」,
/// 故用 5 个编号输入端口而非一个多连端口;execute 按 1→5 顺序收集已连接的,跳过空位。
/// 一个工厂产出图片/音频/视频三个节点,静态类型、逻辑复用。

// 上限 = Seedance 参考图硬上限(9),也够装 ≤9 分镜组的成片聚合。
const AGGREGATE_MAX = 9

const KIND_LABEL: Record<"image" | "audio" | "video", string> = {
  image: "图片",
  audio: "音频",
  video: "视频",
}

function makeAggregateNode(
  kind: "image" | "audio" | "video",
): WorkflowNodeDefinition {
  // 输入端口名 image1..image5;输出端口名(复数)images / audios / videos
  const inputNames = Array.from({ length: AGGREGATE_MAX }, (_, i) => `${kind}${i + 1}`)
  const outputName = `${kind}s`
  const arrayType = `${kind}[]` as PortType

  return {
    type: `aggregate_${kind}`,
    category: "functional",
    label: `${KIND_LABEL[kind]}聚合`,
    description: `把最多 ${AGGREGATE_MAX} 个${KIND_LABEL[kind]}收成一个${KIND_LABEL[kind]}数组,喂给允许多输入的下游节点(如参考图生视频)。`,
    inputs: inputNames.map((name) => ({ name, type: kind as PortType })),
    outputs: [{ name: outputName, type: arrayType }],

    async execute({ inputs }) {
      // 按声明顺序收集已连接(存在且非空)的输入;未连接的端口在 inputs 中缺席
      const collected = inputNames
        .map((name) => inputs[name])
        .filter((value) => value !== undefined && value !== null)
      return { [outputName]: collected }
    },
  }
}

export const aggregateImageNode = makeAggregateNode("image")
export const aggregateAudioNode = makeAggregateNode("audio")
export const aggregateVideoNode = makeAggregateNode("video")
