import type { WorkflowNodeDefinition } from "../node-spec"

/// 字段提取:从结构化数据中取指定路径的值转成文本——
/// structured 输出与 text 输入之间的通用桥(如取 Agent 大纲里的某一章简介喂给下游)。
export const extractNode: WorkflowNodeDefinition = {
  type: "extract",
  category: "functional",
  label: "字段提取",
  description:
    "从结构化数据中按路径取出字段转为文本,是结构化输出与文本输入之间的桥(如取大纲中某一章喂给下游)。",
  inputs: [{ name: "data", type: "structured" }],
  outputs: [{ name: "text", type: "text" }],
  configFields: [
    {
      name: "path",
      label: "字段路径",
      kind: "text",
      placeholder: "点号路径,如 chapters.0.summary;留空取整体 JSON",
    },
  ],

  async execute({ inputs, config }) {
    const data = inputs.data
    if (data === undefined || data === null) {
      throw new Error("字段提取节点缺少输入数据")
    }

    const path = typeof config.path === "string" ? config.path.trim() : ""
    let value: unknown = data
    if (path) {
      for (const segment of path.split(".")) {
        if (value === undefined || value === null || typeof value !== "object") {
          value = undefined
          break
        }
        value = (value as Record<string, unknown>)[segment]
      }
      if (value === undefined) {
        throw new Error(`字段路径 "${path}" 在输入数据中不存在`)
      }
    }

    return {
      text: typeof value === "string" ? value : JSON.stringify(value, null, 2),
    }
  },
}
