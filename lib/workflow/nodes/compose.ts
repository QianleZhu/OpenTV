import type { WorkflowNodeDefinition } from "../node-spec"

/// 剪辑合成:把画面/配音/视频拼成成片。真实实现需要 ffmpeg 服务(独立课题),目前返回占位引用。
export const composeNode: WorkflowNodeDefinition = {
  type: "compose",
  category: "functional",
  label: "剪辑合成",
  description: "把画面、配音、视频片段剪辑合成为最终成片。",
  inputs: [
    { name: "image", type: "image" },
    { name: "audio", type: "audio" },
    { name: "video", type: "video" },
  ],
  outputs: [{ name: "video", type: "video" }],

  async execute() {
    return {
      video: { url: "stub://video/final-cut.mp4", durationSec: 32, stub: true },
    }
  },
}
