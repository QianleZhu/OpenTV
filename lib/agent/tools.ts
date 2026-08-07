// 创作 Agent 的工具层(它的"手")。画布形态下 Agent = 创作对话顾问:不搭工作流 / 不建节点 /
// 不写内容库 / 不生成媒体。手艺标准两条路:①用户「/」引用技巧全文(强制注入);
// ②Agent 渐进披露——system 里有技巧目录(名称+何时使用),Agent 按需 read_skill 取全文
//   (对齐 Claude Code / Codex 的 Agent Skills 模式;AI SDK 无原生 skills 框架,用 tool 自建)。
// 失败一律返回 {ok:false,...} 而非抛错:错误喂回模型,让循环自愈重试。

import { tool, type ToolSet } from "ai"
import { z } from "zod"
import { CHECK_STAGES, STAGE_LABEL, checklistFor } from "./checklists"

export type AgentToolDeps = {
  /// 启用的工具名;缺省(undefined)= 全部启用。由 Agent 配置(可用工具开关)决定
  enabledTools?: readonly string[]
  /// 活跃工作区(技巧库归属);提供则启用 read_skill 渐进披露
  organizationId?: string | null
}

export function buildAgentTools(deps: AgentToolDeps): ToolSet {
  const { enabledTools, organizationId } = deps

  const all: ToolSet = {
    ...(organizationId
      ? {
          read_skill: tool({
            description:
              "按 id 读取技巧库中某条技巧的全文。system 的「技巧库目录」列出了每条技巧的 id、名称与何时使用;当任务命中某条技巧的适用场景时,先读全文再照做,不要凭记忆臆造手艺标准。",
            inputSchema: z.object({ id: z.string().min(1).describe("技巧 id(见 system 技巧库目录)") }),
            execute: async ({ id }) => {
              // 懒加载:服务端专用依赖(prisma)不进客户端 bundle
              const [{ prisma }, { getPromptSkill }] = await Promise.all([
                import("@/lib/db"),
                import("@/lib/skills/store"),
              ])
              const skill = await getPromptSkill(organizationId, id, prisma)
              if (!skill) return { ok: false as const, error: "技巧不存在或不属于当前工作区" }
              return { ok: true as const, name: skill.name, body: skill.body }
            },
          }),
        }
      : {}),
    // 客户端工具(无 execute):画布侧按「节点类型契约」执行——每类节点可更新的字段不同
    // (生图=提示词/画幅/画质;视频=运动提示词/时长/音频;文本=正文;脚本=某镜/某资产的字段…),
    // 具体规范随节点快照注入 system(「可更新字段」一节),fields 按该规范传。
    update_node: tool({
      description:
        "更新用户当前引用的画布节点。fields 的可用字段随节点类型不同——严格按 system 里节点快照附带的「可更新字段」规范传,只传要改的字段。仅在用户明确希望修改时使用;调用前先在回复里说明改了什么、为什么。",
      inputSchema: z.object({
        nodeId: z.string().min(1).describe("节点 id(见 system 的节点快照)"),
        fields: z
          .record(z.string(), z.unknown())
          .describe("要更新的字段(形状见 system 中该节点的「可更新字段」规范)"),
      }),
    }),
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
    // 自检:把清单在**交付那一刻**重新拉到眼前。写进 system 的规则会被长对话稀释,
    // 模型在第 8 轮时对第 1 轮的约束记得很淡;做成工具则是每次交付前重新过一遍。
    self_check: tool({
      description:
        "交付前自检。传入你正要交付的内容所处的阶段,拿回该阶段的检查清单,然后**逐条**对照你刚写的东西给出结论(过 / 不过 + 具体在哪),不过的条目当场改掉再交付。别把清单原样复述给用户——用户要的是结论和改动。",
      inputSchema: z.object({
        stage: z
          .enum(CHECK_STAGES)
          .describe("script=剧本结构 / shots=分镜镜头语言 / prompt=生成提示词 / final=交付前总检"),
      }),
      execute: async ({ stage }) => ({
        ok: true as const,
        stage,
        label: STAGE_LABEL[stage],
        items: checklistFor(stage),
      }),
    }),
  }

  // 未指定则全开;指定则只保留启用的工具(Agent 配置的「可用工具开关」)。
  // 只有 read_skill 恒开:它是渐进披露的机制本身,关掉等于让 Agent 凭记忆臆造手艺标准。
  // update_node 进开关了 —— 它是唯一的写操作,「只给我建议别动我的节点」是合理偏好。
  if (!enabledTools) return all
  const allow = new Set([...enabledTools, "read_skill"])
  return Object.fromEntries(Object.entries(all).filter(([name]) => allow.has(name)))
}
