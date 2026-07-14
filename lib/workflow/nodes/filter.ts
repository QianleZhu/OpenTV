import type { WorkflowNodeDefinition } from "../node-spec"

/// 滤镜:真实实现需要图像处理管线(ffmpeg/sharp 服务),目前标记预设后透传
export const filterNode: WorkflowNodeDefinition = {
  type: "filter",
  category: "functional",
  label: "滤镜",
  description: "对画面应用统一滤镜预设,保持整条内容线的视觉风格一致。",
  inputs: [{ name: "image", type: "image" }],
  outputs: [{ name: "image", type: "image" }],
  configFields: [
    {
      name: "preset",
      label: "滤镜预设",
      kind: "select",
      default: "none",
      options: [
        { value: "none", label: "原片" },
        { value: "film", label: "胶片" },
        { value: "ink", label: "水墨" },
      ],
    },
  ],

  async execute({ inputs, config }) {
    return {
      image: {
        ...(typeof inputs.image === "object" && inputs.image ? inputs.image : {}),
        preset: config.preset ?? "none",
        stub: true,
      },
    }
  },
}
