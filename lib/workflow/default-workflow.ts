// 默认工作流:项目首次进入 workflow 页时自动创建的种子管线。
// 种子图刻意演示扇出(一个输出喂多个输入)与收口合成:
//   灵感 ─spec─► 文案 ─text─┬─► 生图 ─image─► 生视频 ─video─► 视频聚合 ─┐
//                           ├─► 配音 ─audio─────────► 音频聚合 ─────────┤
//                           └─► 生视频(提示词)                          └─► 剪辑合成 ─► 发布
//
// 注:剪辑合成(compose)吃 video[]/audio[](多段),故视频/配音各经聚合节点收成数组后接入。

import type { WorkflowGraph } from "./graph"

export const DEFAULT_WORKFLOW_NAME = "默认工作流"

export function buildDefaultGraph(): WorkflowGraph {
  return {
    nodes: [
      { id: "inspiration", type: "inspiration_input", position: { x: 0, y: 240 } },
      { id: "script", type: "script", position: { x: 260, y: 240 } },
      { id: "image", type: "generate_image", position: { x: 520, y: 80 } },
      { id: "tts", type: "tts", position: { x: 520, y: 400 } },
      { id: "video", type: "generate_video_frames", position: { x: 780, y: 80 } },
      { id: "agg_v", type: "aggregate_video", position: { x: 1040, y: 80 } },
      { id: "agg_a", type: "aggregate_audio", position: { x: 1040, y: 400 } },
      { id: "compose", type: "compose", position: { x: 1300, y: 240 } },
      { id: "publish", type: "publish", position: { x: 1560, y: 240 } },
    ],
    edges: [
      { id: "e-spec", source: "inspiration", sourcePort: "spec", target: "script", targetPort: "spec" },
      // 扇出:文案.text 同时喂生图、配音、生视频(提示词)
      { id: "e-prompt", source: "script", sourcePort: "text", target: "image", targetPort: "prompt" },
      { id: "e-narration", source: "script", sourcePort: "text", target: "tts", targetPort: "text" },
      { id: "e-vprompt", source: "script", sourcePort: "text", target: "video", targetPort: "prompt" },
      { id: "e-frame", source: "image", sourcePort: "image", target: "video", targetPort: "image" },
      // 收口:视频/配音各经聚合 → 剪辑合成 → 发布
      { id: "e-clip", source: "video", sourcePort: "video", target: "agg_v", targetPort: "video1" },
      { id: "e-audio", source: "tts", sourcePort: "audio", target: "agg_a", targetPort: "audio1" },
      { id: "e-videos", source: "agg_v", sourcePort: "videos", target: "compose", targetPort: "videos" },
      { id: "e-audios", source: "agg_a", sourcePort: "audios", target: "compose", targetPort: "audios" },
      { id: "e-final", source: "compose", sourcePort: "video", target: "publish", targetPort: "video" },
    ],
  }
}

// 多工作流的列表/选择/新建/重命名见 project-workflows.ts,统一复用这里的种子图。
