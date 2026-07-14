// 默认工作流:项目首次进入 workflow 页时自动创建的种子管线。
// 种子图刻意演示扇出(一个输出喂多个输入):
//   灵感入口 ─spec─► 文案 ─text─┬─► 生图 ─image─┬─► 生视频 ─video─┐
//                               │               │                 ├─► 剪辑合成 ─► 发布
//                               └─► 配音 ─audio─┼─────────────────┘
//                                               └(image 直连合成)

import type { WorkflowGraph } from "./graph"

export const DEFAULT_WORKFLOW_NAME = "默认工作流"

export function buildDefaultGraph(): WorkflowGraph {
  return {
    nodes: [
      { id: "inspiration", type: "inspiration_input", position: { x: 0, y: 220 } },
      { id: "script", type: "script", position: { x: 280, y: 220 } },
      { id: "image", type: "generate_image", position: { x: 560, y: 80 } },
      { id: "tts", type: "tts", position: { x: 560, y: 380 } },
      { id: "video", type: "generate_video_frames", position: { x: 840, y: 80 } },
      { id: "compose", type: "compose", position: { x: 1120, y: 220 } },
      { id: "publish", type: "publish", position: { x: 1400, y: 220 } },
    ],
    edges: [
      { id: "e-spec", source: "inspiration", sourcePort: "spec", target: "script", targetPort: "spec" },
      // 扇出示例 1:文案.text 同时喂生图与配音
      { id: "e-prompt", source: "script", sourcePort: "text", target: "image", targetPort: "prompt" },
      { id: "e-narration", source: "script", sourcePort: "text", target: "tts", targetPort: "text" },
      // 扇出示例 2:生图.image 同时喂生视频与合成
      { id: "e-frame", source: "image", sourcePort: "image", target: "video", targetPort: "image" },
      { id: "e-still", source: "image", sourcePort: "image", target: "compose", targetPort: "image" },
      { id: "e-clip", source: "video", sourcePort: "video", target: "compose", targetPort: "video" },
      { id: "e-audio", source: "tts", sourcePort: "audio", target: "compose", targetPort: "audio" },
      { id: "e-final", source: "compose", sourcePort: "video", target: "publish", targetPort: "video" },
    ],
  }
}

// 多工作流的列表/选择/新建/重命名见 project-workflows.ts,统一复用这里的种子图。
