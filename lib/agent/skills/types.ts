// Agent Skill 规范:一个 Skill = 一个「技能包」(不是一段提示词),按 Anthropic 渐进式
// 披露分三层——
//   L1 元数据(name/whenToUse):永远在,喂意图分类器 + 让 Agent 知道「有这个包」。
//   L2 概览(overview):技能包命中时装配进 system——领域剧本、硬约定、规范清单(目录)。
//   L3 规范(resources):生图/分镜/光影/配音/脚本… 只在 Agent 真要用某份时按 id 调取。
// system 里只放 L2(概览 + 清单),厚规范挡在 L3 按需拉取——省的是上下文窗口。
// 另附一组已验证的工作流预设(blocks,v0.app 式——组合而非从零发明)。
// 技能包是数据不是代码路径:意图命中后装配进 system,规范经 read_skill_resource 披露,
// 预设经 instantiate 工具实例化。

import type { z } from "zod"
import type { WorkflowGraph } from "@/lib/workflow/graph"

/// L3 资源类型。v1 只有 spec(规范正文)生效;script(可执行)/mcp(服务器配置)先占位,
/// 落地时按 kind 收窄扩展字段即可,不动已有资源。
export type SkillResourceKind = "spec" | "script" | "mcp"

export type SkillResource = {
  /// 资源类型(渐进披露的粒度)
  kind: SkillResourceKind
  /// 取用键:read_skill_resource 按此调取,也是清单里展示的 id
  id: string
  /// 展示名(进 system 清单):生图规范 / 分镜规范 / 光影规范
  title: string
  /// 一行摘要(进 system 清单):让 Agent 判断「什么时候该拉这份」
  summary: string
  /// 惰性加载全文(L3);spec 返回规范正文。可 () => import(...) 把厚文本挡在客户端包外
  load: () => string | Promise<string>
}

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
  /// 从内容对象的 data 自动推导实例化参数(有则可在页面上「选蓝图+选内容」一键建,免填参数;
  /// 无则该预设只走 Agent 显式传参)。返回的参数仍会过 paramsSchema。
  deriveParams?(contentData: unknown): unknown
}

export type AgentSkill = {
  /// Skill id(意图分类的枚举值)
  id: string
  /// 展示名
  name: string
  /// 何时使用(L1;意图分类器的判据文案)
  whenToUse: string
  /// L2:注入 system 的技能包概览——领域剧本、硬约定、生产流程(不含 L3 规范细节)
  overview: string
  /// L3:按需披露的规范/脚本/mcp(清单进 system,全文经 read_skill_resource 调取)
  resources: SkillResource[]
  /// 推荐的内容模板 id(upsert_content 首选)
  contentTemplateId?: string
  /// 已验证的工作流预设
  presets: WorkflowPreset[]
}
