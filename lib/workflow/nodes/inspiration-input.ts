import type { WorkflowNodeDefinition } from "../node-spec"

/// 灵感入口:工作流的起点。目前从运行参数编造 spec(演示);灵感库接入后改为读真实灵感卡。
export const inspirationInputNode: WorkflowNodeDefinition = {
  type: "inspiration_input",
  category: "structural",
  label: "灵感入口",
  description:
    "工作流的起点。接收灵感卡或输入参数,向下游提供本次生产的主题、角度与角色等结构化信息。",
  inputs: [],
  // 固定形状节点:静态声明输出结构,execute() 严格产出这些字段,下游据此感知
  outputs: [
    {
      name: "spec",
      type: "structured",
      schema: [
        { key: "topic", type: "string", description: "本次生产的主题" },
        { key: "angle", type: "string", description: "切入角度" },
        { key: "characters", type: "array", description: "登场角色列表" },
      ],
    },
  ],

  async execute({ inputParams }) {
    return {
      spec: {
        topic:
          typeof inputParams.topic === "string" && inputParams.topic
            ? inputParams.topic
            : "未命名主题",
        angle: "演示角度:从一个小人物的视角切入",
        characters: ["主角", "旁观者"],
      },
    }
  },
}
