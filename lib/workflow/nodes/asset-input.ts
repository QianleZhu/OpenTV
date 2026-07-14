import type { WorkflowNodeDefinition } from "../node-spec"

/// 资产输入:从资产库取素材喂进管线。目前返回占位素材;资产库真实化后接真实对象。
export const assetInputNode: WorkflowNodeDefinition = {
  type: "asset_input",
  category: "structural",
  label: "资产输入",
  description:
    "从资产库取一件素材(角色图、音色、片头等)喂进管线,是跨集物料一致性的关键。",
  inputs: [],
  // 输出类型由 kind 配置(image/audio/video)动态决定;image 为默认兜底
  outputs: [{ name: "asset", type: "image", typeFromConfig: "kind" }],
  configFields: [
    {
      name: "assetId",
      label: "资产",
      kind: "assetRef",
      required: true,
      placeholder: "资产 ID(资产库选择器待接入)",
    },
    {
      name: "kind",
      label: "资产类型",
      kind: "select",
      required: true,
      default: "image",
      options: [
        { value: "image", label: "图片" },
        { value: "audio", label: "音频" },
        { value: "video", label: "视频" },
      ],
    },
  ],

  async execute({ config }) {
    return {
      asset: {
        assetId: config.assetId ?? null,
        kind: config.kind ?? "image",
        url: "/project-covers/song-food.png",
        stub: true,
      },
    }
  },
}
