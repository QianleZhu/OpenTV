import type { PortType, WorkflowNodeDefinition } from "../node-spec"

/// 预览节点:把上游生成的图片/视频「透传」为自身输出——运行时该媒体落进本步 output,
/// 画布(workflow-node.tsx)据此在节点上直接渲染(按原始比例,不裁剪)。纯展示 sink,
/// 也保留透传输出可继续往下接。真正的渲染在前端读 run 输出,这里只透传。
function makePreviewNode(kind: "image" | "video"): WorkflowNodeDefinition {
  const label = kind === "image" ? "图片" : "视频"
  return {
    type: `preview_${kind}`,
    category: "structural",
    label: `${label}预览`,
    description: `在画布上直接查看上游生成的${label}(按原始比例显示,运行后出现)。`,
    inputs: [{ name: kind, type: kind as PortType, required: true }],
    outputs: [{ name: kind, type: kind as PortType }],
    async execute(context) {
      return { [kind]: context.inputs[kind] ?? null }
    },
  }
}

export const previewImageNode = makePreviewNode("image")
export const previewVideoNode = makePreviewNode("video")
