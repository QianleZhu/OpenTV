// 创作 Agent 的工具层(它的"手")。画布形态下 Agent = 创作对话顾问,不搭工作流 / 不建节点 /
// 不写内容库 / 不生成媒体——那批旧工具已删。现仅保留:
//   plan_todos(通用任务清单,可在配置里开关)
//   read_skill_resource(渐进披露:取领域包自带规范全文,恒开)
//   read_skill(渐进披露:取用户勾选的技巧库全文,恒开)
// 失败一律返回 {ok:false,...} 而非抛错:错误喂回模型,让循环自愈重试。

import { tool, type ToolSet } from "ai"
import { z } from "zod"
import type { AgentSkill } from "./skills"

export type AgentToolDeps = {
  projectId: string
  userId: string
  /// 当前命中的领域 Skill(领域规范 read_skill_resource 的来源)
  skill: AgentSkill | null
  /// 启用的工具名;缺省(undefined)= 全部启用。由 Agent 配置(可用工具开关)决定
  enabledTools?: readonly string[]
  /// 为本 Agent 勾选启用的技巧库(元数据;全文经 readSkillBody 按需取)
  promptSkills?: { id: string; name: string; description: string }[]
  /// 按 id 取技巧全文(渐进披露;生产闭包 prisma+projectId,测试注入假件)
  readSkillBody?: (id: string) => Promise<string | null>
}

const fail = (error: string, extra: Record<string, unknown> = {}) => ({ ok: false as const, error, ...extra })

export function buildAgentTools(deps: AgentToolDeps): ToolSet {
  const { skill, enabledTools, promptSkills, readSkillBody } = deps

  const all: ToolSet = {
    plan_todos: tool({
      description:
        "列出/更新你的任务清单(计划先行,逐项推进)。每次全量传当前清单;同一时刻至多一项 in_progress。",
      inputSchema: z.object({
        todos: z
          .array(
            z.object({
              content: z.string().min(1).max(120),
              status: z.enum(["pending", "in_progress", "completed"]),
            }),
          )
          .min(1)
          .max(12),
      }),
      execute: async ({ todos }) => ({ ok: true, todos }),
    }),
  }

  // read_skill_resource / read_skill 是渐进披露的基础设施:不进配置开关,有来源时恒开。
  // system 里只放清单(id/标题/摘要 或 名/描述),Agent 用它按需把某份全文拉进上下文。
  const infra: ToolSet = {}

  if (skill && skill.resources.length > 0) {
    const resources = skill.resources
    infra.read_skill_resource = tool({
      description:
        "调取当前领域包里某份规范的完整内容(渐进式披露)。做分镜/生图/光影/配音/一致性等有手艺标准的建议前,先按 id 取对应规范,严格照它执行,别凭记忆臆造。id 见 system 的规范清单。",
      inputSchema: z.object({ id: z.string().min(1) }),
      execute: async ({ id }) => {
        const res = resources.find((r) => r.id === id)
        if (!res) return fail(`规范 "${id}" 不存在`, { available: resources.map((r) => r.id) })
        try {
          const content = await res.load()
          return { ok: true, id: res.id, title: res.title, kind: res.kind, content }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      },
    })
  }

  const skills = promptSkills ?? []
  if (skills.length > 0 && readSkillBody) {
    infra.read_skill = tool({
      description:
        "读取技巧库中某条技巧的完整内容(渐进式披露)。写分镜/生图/视频提示词等有手艺标准的建议前,先看 system「已启用的技巧库」清单的描述,判断该用哪条,再按 id 取全文,严格照它做,别凭记忆臆造。",
      inputSchema: z.object({ id: z.string().min(1) }),
      execute: async ({ id }) => {
        const meta = skills.find((s) => s.id === id)
        if (!meta) return fail(`技巧 "${id}" 未启用或不存在`, { available: skills.map((s) => s.id) })
        const body = await readSkillBody(id)
        if (body == null) return fail(`技巧 "${id}" 读取失败`)
        return { ok: true, id, name: meta.name, content: body }
      },
    })
  }

  // 未指定则全开;指定则只保留启用的工具(Agent 配置的「可用工具开关」);基础设施工具恒叠加
  const toggleable = !enabledTools
    ? all
    : Object.fromEntries(Object.entries(all).filter(([name]) => new Set(enabledTools).has(name)))
  return { ...toggleable, ...infra }
}
