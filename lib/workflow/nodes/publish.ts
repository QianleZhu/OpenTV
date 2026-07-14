import type { WorkflowNodeDefinition } from "../node-spec"

/// 发布:工作流的终点。真实平台对接(抖音/快手/B 站开放平台)是独立课题,目前记录动作。
export const publishNode: WorkflowNodeDefinition = {
  type: "publish",
  category: "structural",
  label: "发布",
  description: "工作流的终点。接收最终成片,发布到选定的社交平台。",
  inputs: [{ name: "video", type: "video" }],
  outputs: [],
  configFields: [
    {
      name: "platform",
      label: "发布平台",
      kind: "select",
      default: "douyin",
      options: [
        { value: "douyin", label: "抖音" },
        { value: "kuaishou", label: "快手" },
        { value: "bilibili", label: "B 站" },
      ],
    },
  ],

  async execute({ config }) {
    return {
      published: {
        platform: config.platform ?? "douyin",
        note: "已发布(演示)",
        stub: true,
      },
    }
  },
}
