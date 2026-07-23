// 规划 Agent 的工具层(它的"手"):全部打到已有真实模块,产物必过校验器——
// 内容对象过 contentCreateBody,工作流图过 validateGraph(v0.app 式「约束输出空间」)。
// 失败一律返回 {ok:false,...} 而非抛错:错误喂回模型,让循环自愈重试。
// 副作用经注入面(db/triggerRun)进出,测试用假件锁行为。

import { tool, type ToolSet } from "ai"
import { z } from "zod"
import { getTemplate } from "@/lib/content/templates"
import { contentCreateBody } from "@/lib/content/validation"
import { contentDataZod, outlineSchema } from "@/lib/content/data-schema"
import {
  createContentObject,
  updateContentObject,
  getContentObject,
  type ContentStoreDatabase,
} from "@/lib/content/store"
import {
  validateGraph,
  workflowGraphSchema,
  findDanglingRequiredInputs,
  type WorkflowGraph,
} from "@/lib/workflow/graph"
import { buildInitialConfig } from "@/lib/workflow/node-catalog"
import { findTemplateIssues } from "@/lib/workflow/template-vars"
import { autoLayout } from "@/lib/workflow/auto-layout"
import type { TriggerRunResult } from "@/lib/workflow/trigger-run"
import type { AgentSkill } from "./skills"
import { nodeSpecFor, catalogIndex } from "./system-prompt"

type AgentDatabase = ContentStoreDatabase & {
  workflowDefinition: {
    create(args: unknown): Promise<{ id: string; name: string }>
    findFirst(args: unknown): Promise<{ id: string; name: string; graph: unknown } | null>
    update(args: unknown): Promise<{ id: string }>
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
  /// 为本 Agent 勾选启用的技巧库(元数据;全文经 readSkillBody 按需取)
  promptSkills?: { id: string; name: string; description: string }[]
  /// 按 id 取技巧全文(渐进披露;生产闭包 prisma+projectId,测试注入假件)
  readSkillBody?: (id: string) => Promise<string | null>
}

const fail = (error: string, extra: Record<string, unknown> = {}) => ({ ok: false as const, error, ...extra })

/// 增量合并:把 Agent 本批写的 patch 并入库里已有的 base——**只增不毁**。
/// 缘由:Agent 只能分批写入(一次填不完所有字段),而库里的 data 是「整列替换」;若直接替换,
/// 后一批就会抹掉前一批已写的字段、更会抹掉生产写回的媒体(shotGroups[].video 等)。故此处先合并再落库。
///   - patch 里为 null / undefined 的键 → **跳过**(不覆盖 base):本批没填 ≠ 要清空;
///     也保护生产写回的媒体 url 不被 Agent 的空值顶掉。
///   - 两边都是普通对象 → 递归合并(可深层增量填,如先写 hero.name 再补 hero.form)。
///   - 两边都是数组 → 按下标递归合并(逐元素增量填 / 追加;不缩短、不重排——清空/删项是人审关的事,走人手 PATCH)。
///   - 其余(标量、两边类型不一致)→ 用 patch 覆盖。
/// 注:清空某字段 / 删除数组项 不走本工具,由人在内容库表单(整档 PATCH)完成。
export function mergeContentData(base: unknown, patch: unknown): unknown {
  if (patch === null || patch === undefined) return base
  const isObj = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === "object" && !Array.isArray(v)
  if (isObj(base) && isObj(patch)) {
    const out: Record<string, unknown> = { ...base }
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === undefined) continue // 跳过:不用空值覆盖已有
      out[k] = k in base ? mergeContentData(base[k], v) : v
    }
    return out
  }
  if (Array.isArray(base) && Array.isArray(patch)) {
    return patch.map((v, i) => (i < base.length ? mergeContentData(base[i], v) : v))
  }
  return patch
}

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

/// 把 Agent 给的原始图处理成可落库的图(build/update 共用):
/// 结构过 zod → 按目录补 config 默认值 → 过语义校验 → 必填输入连线检查 → 拓扑排版。
/// 任一步不过返回 {ok:false},错误喂回 Agent 自愈;全过返回排版后的图。
function processAgentGraph(
  raw: unknown,
): { ok: true; graph: WorkflowGraph } | { ok: false; error: string; extra: Record<string, unknown> } {
  const structural = workflowGraphSchema.safeParse(raw)
  if (!structural.success) {
    return { ok: false, error: "图结构不合法(nodes/edges 形状)", extra: { issues: structural.error.issues.slice(0, 5) } }
  }
  // 按节点目录补齐 config 默认值(Agent 提供的覆盖默认):既填漏填参数,也让「端口随 config 定型」正确解析
  const filled: WorkflowGraph = {
    nodes: structural.data.nodes.map((node) => ({
      ...node,
      config: { ...buildInitialConfig(node.type), ...(node.config ?? {}) },
    })),
    edges: structural.data.edges,
  }
  const validation = validateGraph(filled)
  if (!validation.ok) return { ok: false, error: "图校验未通过,修正后重试", extra: { errors: validation.errors } }
  const dangling = findDanglingRequiredInputs(filled)
  if (dangling.length > 0) return { ok: false, error: "有必填输入未连线,补上连线后重试", extra: { errors: dangling } }
  // 模板注入校验:userPrompt 里的 {{}} 变量必须能从上游解析(漏 input. 前缀 / 字段不存在都拦)
  const templateIssues = findTemplateIssues(filled)
  if (templateIssues.length > 0) {
    return {
      ok: false,
      error: "提示词模板变量取不到值,修正后重试(用 {{input.字段名}} 引用上游输出的字段)",
      extra: { errors: templateIssues },
    }
  }
  // 坐标统一排版(拓扑分层成列),忽略 Agent 给的位置——否则节点会堆在一起
  return { ok: true, graph: autoLayout(filled) }
}

export function buildAgentTools(deps: AgentToolDeps): ToolSet {
  const { projectId, userId, skill, db, enabledTools, promptSkills, readSkillBody } = deps

  // 选了 TYPE → upsert_content 用该类型的内容模板 schema(schema 即规范);Agent 只往字段填 data。
  const typeTemplate = skill?.contentTemplateId ? getTemplate(skill.contentTemplateId) : undefined
  const upsertContentDesc =
    (typeTemplate
      ? `把内容写进内容库(新建或更新)。当前类型「${typeTemplate.name}」已固定 schema——**只能按下列字段填 data**(值填中文;媒体字段填 null;不要发明字段、不要改 key)。字段清单:\n${outlineSchema(typeTemplate.schema)}`
      : "把内容写进内容库(新建或更新)。data 须符合内容 schema 的字段结构。") +
    "\n传 contentId = 更新该对象 data(按它自己的 schema 校验);不传 = 新建(需 name,用当前类型 schema)。" +
    "\n更新是**增量合并,只增不毁**:可分多次写,每次只填本批要写/要补的字段即可——没填或填 null 的字段保持原值,不会被清空(数组按下标逐元素合并,可追加;清空字段/删数组项请走内容库表单)。"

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

    // upsert:传 contentId=更新(按该对象自己的 schema 校验),不传=新建(用当前 TYPE schema)。
    upsert_content: tool({
      description: upsertContentDesc,
      inputSchema: z.object({
        contentId: z.string().min(1).optional(),
        name: z.string().min(1).max(100).optional(),
        description: z.string().max(500).optional(),
        data: z.record(z.string(), z.unknown()),
      }),
      execute: async ({ contentId, name, description, data }) => {
        try {
          if (contentId) {
            // 更新:读回拿该对象的 schema 校验 data
            const obj = await getContentObject(projectId, contentId, db)
            if (!obj) return fail("内容对象不存在或不属于本项目")
            const check = contentDataZod(obj.schema).safeParse(data)
            if (!check.success) {
              return fail("data 不符合该内容的 schema:按声明字段填,别发明字段/改 key", {
                issues: check.error.issues.slice(0, 8),
              })
            }
            // 增量合并进已有 data:本批没填 / 传 null 的字段保持原值(不清空),生产写回的媒体也不会被顶掉。
            const merged = mergeContentData(obj.data, data)
            const patch: { data: unknown; name?: string; description?: string | null } = { data: merged }
            if (name !== undefined) patch.name = name
            if (description !== undefined) patch.description = description
            const updated = await updateContentObject({ projectId, id: contentId, patch }, db)
            if (!updated) return fail("内容对象不存在或不属于本项目")
            return { ok: true, contentId, updated: true }
          }
          // 新建:用当前 TYPE 的模板 schema(schema 即规范)
          if (!typeTemplate) return fail("未确定内容模板:请先选择类型(TYPE)")
          if (!name) return fail("新建内容需要 name")
          const check = contentDataZod(typeTemplate.schema).safeParse(data)
          if (!check.success) {
            return fail(
              "data 不符合当前类型的 schema:只能按声明字段填值,别发明字段/改 key(字段清单见本工具说明)",
              { issues: check.error.issues.slice(0, 8) },
            )
          }
          const parsed = contentCreateBody.safeParse({
            name,
            kind: typeTemplate.id,
            description,
            schema: typeTemplate.schema,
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
              kind: typeTemplate.id,
              description: description ?? null,
              schema: typeTemplate.schema,
              data,
            },
            db,
          )
          return { ok: true, contentId: created.id, name, created: true, templateId: typeTemplate.id }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      },
    }),

    instantiate_workflow_preset: tool({
      description:
        "首选的搭图方式:从当前领域 Skill 的已验证预设实例化工作流并绑定内容对象。**默认按所选内容自动推导参数**(角色数、分镜组数等——让工作流真正贴合内容:每个角色一个参考图槽、每个分镜组一条生视频支线),无需手填;要覆盖再显式传 params(逐键覆盖推导值)。预设与参数规格见 system 提示;参数不合法会被拒并说明原因。返回里带上实际用到的 params。",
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
          // 默认从所选内容推导参数(角色数/分镜组数…),让工作流贴合内容;Agent 显式传的字段再逐键覆盖。
          // 不推导会退回 zod 默认(如 entities=["主角"]、characterCount=1),把内容架空——参考图槽数对不上
          // 角色数,@图片N 参考映射也就错了(这正是之前 depth 生产线只出「主角」一个空槽的原因)。
          let derived: unknown = undefined
          if (preset.deriveParams) {
            const obj = await getContentObject(projectId, contentId, db)
            if (obj) derived = preset.deriveParams(obj.data)
          }
          const isObj = (v: unknown): v is Record<string, unknown> =>
            !!v && typeof v === "object" && !Array.isArray(v)
          const effective = isObj(derived) && isObj(params) ? { ...derived, ...params } : (params ?? derived)
          const parsedParams = preset.paramsSchema.safeParse(effective)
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
          return {
            ok: true,
            workflowId: created.id,
            name: created.name,
            nodeCount: graph.nodes.length,
            params: parsedParams.data,
          }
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
          const processed = processAgentGraph(graph)
          if (!processed.ok) return fail(processed.error, processed.extra)
          const created = await db.workflowDefinition.create({
            data: { projectId, createdById: userId, name, status: "draft", graph: processed.graph },
            select: { id: true, name: true },
          })
          return { ok: true, workflowId: created.id, name: created.name, nodeCount: processed.graph.nodes.length }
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

    read_content: tool({
      description:
        "读回某个内容对象的完整 data(改内容前先读,别凭记忆;id 见项目现状 / upsert_content 返回)。",
      inputSchema: z.object({ contentId: z.string().min(1) }),
      execute: async ({ contentId }) => {
        try {
          const obj = await getContentObject(projectId, contentId, db)
          if (!obj) return fail("内容对象不存在或不属于本项目")
          return { ok: true, contentId: obj.id, name: obj.name, kind: obj.kind, data: obj.data }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      },
    }),

    read_workflow: tool({
      description:
        "读回某张工作流图的节点/连线/配置(改图前先读);返回还会标出未连线的必填输入,便于精准修复。",
      inputSchema: z.object({ workflowId: z.string().min(1) }),
      execute: async ({ workflowId }) => {
        try {
          const wf = await db.workflowDefinition.findFirst({
            where: { id: workflowId, projectId, deletedAt: null },
            select: { id: true, name: true, graph: true },
          })
          if (!wf) return fail("工作流不存在或不属于本项目")
          const parsed = workflowGraphSchema.safeParse(wf.graph)
          if (!parsed.success) return fail("工作流图结构异常", { issues: parsed.error.issues.slice(0, 3) })
          const g = parsed.data
          return {
            ok: true,
            workflowId: wf.id,
            name: wf.name,
            nodes: g.nodes.map((n) => ({ id: n.id, type: n.type, config: n.config ?? {} })),
            edges: g.edges.map((e) => ({
              source: e.source,
              sourcePort: e.sourcePort,
              target: e.target,
              targetPort: e.targetPort,
            })),
            danglingRequiredInputs: findDanglingRequiredInputs(g),
          }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      },
    }),

    update_workflow: tool({
      description:
        "原地更新某张工作流图(先 read_workflow 看清现状再改)。整图替换:自动补默认配置、过校验与必填输入检查,不合法返回错误清单、不落库。",
      inputSchema: z.object({ workflowId: z.string().min(1), graph: z.unknown() }),
      execute: async ({ workflowId, graph }) => {
        try {
          const owned = await db.workflowDefinition.findFirst({
            where: { id: workflowId, projectId, deletedAt: null },
            select: { id: true },
          })
          if (!owned) return fail("工作流不存在或不属于本项目")
          const processed = processAgentGraph(graph)
          if (!processed.ok) return fail(processed.error, processed.extra)
          await db.workflowDefinition.update({
            where: { id: workflowId },
            data: { graph: processed.graph },
            select: { id: true },
          })
          return { ok: true, workflowId, nodeCount: processed.graph.nodes.length }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      },
    }),
  }

  // read_skill_resource 是渐进披露的基础设施:不进配置开关,命中技能包且有规范时恒开。
  // system 里只放规范清单(id/标题/摘要),Agent 用它按需把某份规范全文拉进上下文。
  const infra: ToolSet = {}

  // read_node_spec:节点清单 + 端口/配置详情都按需查(连名录都不进系统提示词,持续瘦身)。恒开。
  infra.read_node_spec = tool({
    description:
      "查节点。不传 types → 列出所有可用节点(type + 一句话说明);传 types → 返回这些节点的端口(名:类型,含 config 依赖标注)+ 配置字段详情。用 build_workflow 自由搭图前:先不传参列节点,再按 type 查详情,别凭记忆连端口(第一次搭图校验失败多因此)。",
    inputSchema: z.object({ types: z.array(z.string().min(1)).max(20).optional() }),
    execute: async ({ types }) =>
      types && types.length > 0
        ? { ok: true, nodes: nodeSpecFor(types) }
        : { ok: true, index: catalogIndex() },
  })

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

  // read_skill 是技巧库的渐进披露入口(与 read_skill_resource 同范式):不进配置开关,有启用技巧时恒开。
  // system 里只放技巧清单(id/名/描述),Agent 用它按需把某条技巧全文拉进上下文。
  const skills = promptSkills ?? []
  if (skills.length > 0 && readSkillBody) {
    infra.read_skill = tool({
      description:
        "读取技巧库中某条技巧的完整内容(渐进式披露)。写分镜/生图/视频提示词等有手艺标准的步骤前,先看 system「已启用的技巧库」清单的描述,判断该用哪条,再按 id 取全文,严格照它做,别凭记忆臆造。",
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
