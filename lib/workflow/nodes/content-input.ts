import type { WorkflowNodeDefinition } from "../node-spec"

/// 运行触发时,各 content_input 选中的切片按 nodeId 存进 inputParams 的这个键(见 run 触发)。
/// 用 map 而非单值:一张图可以有多个 content_input,各取各的,互不串味。
export const CONTENT_SLICE_KEY = "__content"

/// 内容输入:把项目内容库里某个共享产物(小说/剧本/知识库…)的切片引入工作流。
/// 是可选的「来源节点」——通用工作流不需要它;要消费共享内容时才放一个。
/// 绑定见配置里的 contentRef(选对象 + 路径 + 是否迭代),输出 schema 由所选切片快照而来。
export const contentInputNode: WorkflowNodeDefinition = {
  type: "content_input",
  category: "structural",
  label: "内容输入",
  description:
    "从内容库引用一个共享产物的切片(如小说的某一章、剧本的某个人物),作为工作流的结构化输入。",
  inputs: [],
  // 输出结构 = 绑定时快照进 config.outputSchema 的字段(所选对象/切片的 schema)
  outputs: [{ name: "output", type: "structured", schemaFromConfig: "outputSchema" }],
  configFields: [
    {
      // 绑定内容对象 + 选择路径 + 是否迭代;抽屉里由专属控件渲染,并写入
      // contentObjectId / selectorPath / iterate / outputSchema 四个 config 键
      name: "content",
      label: "绑定内容",
      kind: "contentRef",
    },
  ],

  async execute(context) {
    const boundId =
      typeof context.config.contentObjectId === "string"
        ? context.config.contentObjectId.trim()
        : ""
    if (!boundId) {
      throw new Error("内容输入节点未绑定内容对象")
    }

    // 触发运行时已把各 content_input 的切片按 nodeId 解析进 inputParams(D7:跨运行只走输入)。
    // 键存在即已解析(值可能是 null——如迭代下标越界或字段本就为空,如实透传,不编造占位)。
    const map = context.inputParams[CONTENT_SLICE_KEY]
    const nodeId = context.nodeId
    if (map && typeof map === "object" && nodeId && nodeId in (map as Record<string, unknown>)) {
      return { output: (map as Record<string, unknown>)[nodeId] ?? null }
    }

    throw new Error("绑定的内容对象未解析(可能已删除),请重新绑定后再运行")
  },
}
