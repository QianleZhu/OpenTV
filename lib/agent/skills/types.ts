// Agent Skill 规范:一个 Skill = 一份领域剧本(注入 system 的品味与约定)
// + 一组已验证的工作流预设(blocks,v0.app 式——组合而非从零发明)。
// Skill 是数据不是代码路径:意图命中后装配进 system,预设经 instantiate 工具实例化。

import type { z } from "zod"
import type { WorkflowGraph } from "@/lib/workflow/graph"

export type WorkflowPreset = {
  /// 预设 id(instantiate_workflow_preset 工具按此选取)
  id: string
  /// 展示名(也是实例化后工作流的默认名)
  name: string
  /// 给 Agent 看的说明:这张图做什么、参数怎么填
  description: string
  /// 实例化参数的 zod 校验(不合法直接拒,错误喂回 Agent)
  paramsSchema: z.ZodType
  /// 生成绑定到内容对象的图;产物必过 validateGraph(测试锁定)
  build(contentId: string, params: unknown): WorkflowGraph
}

export type AgentSkill = {
  /// Skill id(意图分类的枚举值)
  id: string
  /// 展示名
  name: string
  /// 何时使用(意图分类器的判据文案)
  whenToUse: string
  /// 注入 system 的领域剧本(品味、约定、流程)
  system: string
  /// 推荐的内容模板 id(create_content 首选)
  contentTemplateId?: string
  /// 已验证的工作流预设
  presets: WorkflowPreset[]
}
