// 规划 Agent 的工具层(它的"手"):全部打到已有真实模块,产物必过校验器——
// 内容对象过 contentCreateBody,工作流图过 validateGraph(v0.app 式「约束输出空间」)。
// 失败一律返回 {ok:false,...} 而非抛错:错误喂回模型,让循环自愈重试。
// 副作用经注入面(db/triggerRun)进出,测试用假件锁行为。

import { tool, type ToolSet } from "ai"
import { z } from "zod"
import { getTemplate } from "@/lib/content/templates"
import { contentCreateBody } from "@/lib/content/validation"
import { createContentObject, updateContentObject, type ContentStoreDatabase } from "@/lib/content/store"
import { validateGraph, workflowGraphSchema } from "@/lib/workflow/graph"
import { autoLayout } from "@/lib/workflow/auto-layout"
import type { TriggerRunResult } from "@/lib/workflow/trigger-run"
import type { AgentSkill } from "./skills"

type AgentDatabase = ContentStoreDatabase & {
  workflowDefinition: {
    create(args: unknown): Promise<{ id: string; name: string }>
  }
  workflowRun: {
    /// 带 steps 关系查询;prisma 静态类型不含关系,返回在调用处收窄(与 assets store 同法)
    findUnique(args: unknown): Promise<unknown>
  }
}

/// read_run_results 的查询投影
type RunWithSteps = {
  id: string
  projectId: string
  status: string
  progress: number | null
  error: string | null
  steps: { nodeId: string; nodeType: string; status: string; output: unknown }[]
}

export type AgentToolDeps = {
  projectId: string
  userId: string
  /// 当前命中的领域 Skill(预设来源)
  skill: AgentSkill | null
  db: AgentDatabase
  /// 与手动运行完全同路径的触发器(生产传 triggerWorkflowRun,测试注入假件)
  triggerRun: (input: {
    projectId: string
    workflowId: string
    createdById: string
    topic?: string
    itemIndex?: number
  }) => Promise<TriggerRunResult>
  /// 启用的工具名;缺省(undefined)= 全部启用。由 Agent 配置(可用工具开关)决定
  enabledTools?: readonly string[]
}

const fail = (error: string, extra: Record<string, unknown> = {}) => ({ ok: false as const, error, ...extra })

/// 从一步输出里捞媒体 url(汇报产物用):顶层端口值的 url + 数组元素的 url
function mediaUrlsOf(output: unknown): string[] {
  if (!output || typeof output !== "object") return []
  const urls: string[] = []
  for (const value of Object.values(output as Record<string, unknown>)) {
    const list = Array.isArray(value) ? value : [value]
    for (const item of list) {
      const url = item && typeof item === "object" ? (item as { url?: unknown }).url : undefined
      if (typeof url === "string" && /^https?:\/\//.test(url)) urls.push(url)
    }
  }
  return urls
}

export function buildAgentTools(deps: AgentToolDeps): ToolSet {
  const { projectId, userId, skill, db, enabledTools } = deps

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

    create_content: tool({
      description:
        "按内容模板创建内容对象(剧本/角色/分镜等落进内容库)。data 必须符合模板 schema 的字段结构;写回类媒体字段一律填 null。",
      inputSchema: z.object({
        templateId: z.string().min(1),
        name: z.string().min(1).max(100),
        description: z.string().max(500).optional(),
        data: z.record(z.string(), z.unknown()),
      }),
      execute: async ({ templateId, name, description, data }) => {
        try {
          const template = getTemplate(templateId)
          if (!template) return fail(`内容模板 "${templateId}" 不存在`)
          const parsed = contentCreateBody.safeParse({
            name,
            kind: template.id,
            description,
            schema: template.schema,
            data,
          })
          if (!parsed.success) {
            return fail("内容对象校验未通过", { issues: parsed.error.issues.slice(0, 5) })
          }
          const created = await createContentObject(
            {
              projectId,
              createdById: userId,
              name,
              kind: template.id,
              description: description ?? null,
              schema: template.schema,
              data,
            },
            db,
          )
          return { ok: true, contentId: created.id, name }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      },
    }),

    update_content: tool({
      description: "整体替换某个内容对象的 data(修改剧本/补字段)。先读清当前内容再改,别凭记忆。",
      inputSchema: z.object({
        contentId: z.string().min(1),
        data: z.record(z.string(), z.unknown()),
      }),
      execute: async ({ contentId, data }) => {
        try {
          const updated = await updateContentObject({ projectId, id: contentId, patch: { data } }, db)
          if (!updated) return fail("内容对象不存在或不属于本项目")
          return { ok: true, contentId }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      },
    }),

    instantiate_workflow_preset: tool({
      description:
        "首选的搭图方式:从当前领域 Skill 的已验证预设实例化工作流并绑定内容对象。预设与参数规格见 system 提示;参数不合法会被拒并说明原因。",
      inputSchema: z.object({
        presetId: z.string().min(1),
        contentId: z.string().min(1),
        name: z.string().max(100).optional(),
        params: z.unknown(),
      }),
      execute: async ({ presetId, contentId, name, params }) => {
        try {
          const preset = skill?.presets.find((p) => p.id === presetId)
          if (!preset) {
            return fail(`预设 "${presetId}" 不存在`, {
              available: skill?.presets.map((p) => p.id) ?? [],
            })
          }
          const parsedParams = preset.paramsSchema.safeParse(params)
          if (!parsedParams.success) {
            return fail("预设参数不合法", { issues: parsedParams.error.issues.slice(0, 5) })
          }
          const graph = preset.build(contentId, parsedParams.data)
          const validation = validateGraph(graph)
          if (!validation.ok) return fail("预设图校验未通过(内部错误)", { errors: validation.errors })
          const created = await db.workflowDefinition.create({
            data: {
              projectId,
              createdById: userId,
              name: name ?? preset.name,
              status: "draft",
              graph,
            },
            select: { id: true, name: true },
          })
          return { ok: true, workflowId: created.id, name: created.name, nodeCount: graph.nodes.length }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      },
    }),

    build_workflow: tool({
      description:
        "兜底的搭图方式(预设覆盖不了时用):按节点目录自由组装工作流图。只需给出节点(id/type/config)与连线,坐标可省略——系统会自动排版成列,别自己算位置。图必须通过校验;失败会返回错误清单,修正后重试。",
      inputSchema: z.object({
        name: z.string().min(1).max(100),
        graph: z.unknown(),
      }),
      execute: async ({ name, graph }) => {
        try {
          const structural = workflowGraphSchema.safeParse(graph)
          if (!structural.success) {
            return fail("图结构不合法(nodes/edges 形状)", {
              issues: structural.error.issues.slice(0, 5),
            })
          }
          const validation = validateGraph(structural.data)
          if (!validation.ok) return fail("图校验未通过,修正后重试", { errors: validation.errors })
          // 坐标由我们统一排版(拓扑分层成列),忽略 Agent 给的位置——否则节点会堆在一起
          const graphLaidOut = autoLayout(structural.data)
          const created = await db.workflowDefinition.create({
            data: { projectId, createdById: userId, name, status: "draft", graph: graphLaidOut },
            select: { id: true, name: true },
          })
          return { ok: true, workflowId: created.id, name: created.name, nodeCount: graphLaidOut.nodes.length }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      },
    }),

    run_workflow: tool({
      description:
        "触发一次工作流运行(消耗真实费用!)。必须先向用户说明将发生什么并获得明确同意后才能调用。",
      inputSchema: z.object({
        workflowId: z.string().min(1),
        topic: z.string().max(120).optional(),
        itemIndex: z.number().int().min(0).optional(),
      }),
      execute: async ({ workflowId, topic, itemIndex }) => {
        try {
          const result = await deps.triggerRun({ projectId, workflowId, createdById: userId, topic, itemIndex })
          if (!result.ok) return fail(result.error, { details: result.details })
          return { ok: true, runId: result.runId, note: "已开始运行,可用 read_run_results 查看进展与产物" }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      },
    }),

    read_run_results: tool({
      description: "读取一次运行的状态与各步骤产物(媒体给 url),用于向用户汇报或决定下一步。",
      inputSchema: z.object({ runId: z.string().min(1) }),
      execute: async ({ runId }) => {
        try {
          const run = (await db.workflowRun.findUnique({
            where: { id: runId },
            select: {
              id: true,
              projectId: true,
              status: true,
              progress: true,
              error: true,
              steps: {
                select: { nodeId: true, nodeType: true, status: true, output: true },
                orderBy: { startedAt: "asc" },
              },
            },
          })) as RunWithSteps | null
          if (!run || run.projectId !== projectId) return fail("运行不存在或不属于本项目")
          return {
            ok: true,
            status: run.status,
            progress: run.progress,
            error: run.error,
            steps: run.steps.map((step) => ({
              nodeId: step.nodeId,
              nodeType: step.nodeType,
              status: step.status,
              media: mediaUrlsOf(step.output),
            })),
          }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      },
    }),
  }

  // read_skill_resource 是渐进披露的基础设施:不进配置开关,命中技能包且有规范时恒开。
  // system 里只放规范清单(id/标题/摘要),Agent 用它按需把某份规范全文拉进上下文。
  const infra: ToolSet = {}
  if (skill && skill.resources.length > 0) {
    const resources = skill.resources
    infra.read_skill_resource = tool({
      description:
        "调取当前技能包里某份规范的完整内容(渐进式披露)。做分镜/生图/光影/配音/一致性等有手艺标准的步骤前,先按 id 取对应规范,严格照它执行,别凭记忆臆造。id 见 system 的规范清单。",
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

  // 未指定则全开;指定则只保留启用的工具(Agent 配置的「可用工具开关」);基础设施工具恒叠加
  const toggleable = !enabledTools
    ? all
    : Object.fromEntries(Object.entries(all).filter(([name]) => new Set(enabledTools).has(name)))
  return { ...toggleable, ...infra }
}
