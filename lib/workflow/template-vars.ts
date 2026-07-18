// 提示词模板({{}} 注入)的变量提示与语法检查——纯逻辑,画布(编辑器)与配置抽屉共用。
// 能提示哪些字段取决于上游连的是什么:上游是开了 JSON 输出的 Agent 时,
// 用它声明的 outputSchema 给出精确字段;否则只提示通用的 {{input}} / {{topic}}。

import { getNodeType, resolveOutputSchema } from "./node-catalog"
import type { WorkflowGraph } from "./graph"

export type TemplateVar = { expr: string; label: string }

export type TemplateContext = {
  /// 可插入的变量(供 UI 做 chips)
  vars: TemplateVar[]
  /// 可用的裸名参数根(如 topic),校验时不当作未知变量
  knownParams: string[]
  /// 上游输出的顶层字段名;null = 结构未知(不校验 input.* 字段,避免误报)
  inputFields: string[] | null
  /// input 端口是否已连上游
  hasInput: boolean
}

export type TemplateIssue = { level: "error" | "warning"; message: string }

/// 运行弹窗采集的硬输入参数(目前只有主题)
const RUN_PARAMS: TemplateVar[] = [{ expr: "topic", label: "运行主题" }]

/// 为某个节点解析「用户提示词里能注入哪些变量」。
/// 只看喂给该节点 input 端口的那条边的上游(扇入=1),读上游输出端口声明的字段结构——
/// 静态声明(灵感入口)或配置驱动(Agent / Interface)一视同仁。
export function resolveTemplateContext(
  nodeId: string,
  graph: WorkflowGraph,
): TemplateContext {
  const vars: TemplateVar[] = [{ expr: "input", label: "整个上游输出" }, ...RUN_PARAMS]
  let inputFields: string[] | null = null

  const edge = graph.edges.find((e) => e.target === nodeId && e.targetPort === "input")
  const source = edge && graph.nodes.find((n) => n.id === edge.source)

  if (edge && source) {
    const def = getNodeType(source.type)
    const port = def?.outputs.find((p) => p.name === edge.sourcePort)
    const schema = port ? resolveOutputSchema(port, source.config) : null
    if (schema) {
      inputFields = schema.map((r) => r.key.trim()).filter(Boolean)
      for (const row of schema) {
        const key = row.key.trim()
        if (key) vars.push({ expr: `input.${key}`, label: row.description || key })
      }
    }
  }

  return {
    vars,
    knownParams: RUN_PARAMS.map((v) => v.expr),
    inputFields,
    hasInput: Boolean(edge),
  }
}

/// 校验模板文本里的 {{}} 注入:未闭合、空表达式、未知变量、(已知 schema 时)字段不存在。
export function validateTemplate(text: string, ctx: TemplateContext): TemplateIssue[] {
  const issues: TemplateIssue[] = []
  const seen = new Set<string>()
  const push = (issue: TemplateIssue) => {
    if (seen.has(issue.message)) return
    seen.add(issue.message)
    issues.push(issue)
  }

  const matches = [...text.matchAll(/\{\{([^{}]*)\}\}/g)]
  // 未闭合:出现的 "{{" 多于成对匹配数
  const opens = (text.match(/\{\{/g) ?? []).length
  if (opens > matches.length) {
    push({ level: "error", message: "有未闭合的 {{ }}" })
  }

  for (const match of matches) {
    const expr = match[1].trim()
    if (!expr) {
      push({ level: "error", message: "空的注入表达式 {{}}" })
      continue
    }
    const segments = expr.split(".").map((s) => s.trim())
    const root = segments[0]

    if (root === "input") {
      const field = segments[1]
      if (ctx.inputFields && field && !ctx.inputFields.includes(field)) {
        push({ level: "warning", message: `上游输出没有字段「${field}」` })
      }
    } else if (root === "params") {
      // params 是松散参数袋,不校验具体键
    } else if (!ctx.knownParams.includes(root)) {
      push({
        level: "warning",
        message: `未知变量「${expr}」——用 {{input.字段}} 引用上游输出,或 ${ctx.knownParams.join("、")}`,
      })
    }
  }

  return issues
}

/// 扫全图的模板注入问题(Agent 搭图/改图时用):对每个节点的可注入配置字段(如 agent 的
/// userPrompt),按其上游解析可用变量并校验 {{}}——漏写 input. 前缀、引用了上游没有的字段等,
/// 都收成人话错误喂回 Agent。这是把 UI 已有的模板校验搬到搭图闸上,防止「变量取不到、提示词空跑」。
export function findTemplateIssues(graph: WorkflowGraph): string[] {
  const out: string[] = []
  for (const node of graph.nodes) {
    const fields = getNodeType(node.type)?.configFields
    if (!fields) continue
    const ctx = resolveTemplateContext(node.id, graph)
    for (const field of fields) {
      if (!field.templated) continue
      const value = node.config?.[field.name]
      if (typeof value !== "string" || !value.includes("{{")) continue
      for (const issue of validateTemplate(value, ctx)) {
        out.push(`节点 ${node.id} 的「${field.label}」:${issue.message}`)
      }
    }
  }
  return out
}
