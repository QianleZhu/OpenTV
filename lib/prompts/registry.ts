// 系统提示词注册表:哪些提示词可以在 /prompts 管理页调,以及各自的代码默认值。
//
// 机制(2026-08-06):**代码默认值 + DB 覆盖**。
//   · 默认值就是原来写在代码里的那些(git 版本化、可回退、有注释)
//   · 管理页写入 PromptOverride 表 = 运行时覆盖,**改完立即生效,不用部署**
//   · 恢复默认 = 删掉覆盖行
// 解析在 lib/prompts/store.ts(server-only);本文件是纯数据 + 纯函数,前后端都能引。
//
// 新增一条可调提示词 = ① 把正文写成模板常量(变量用 {{name}} 占位)② 在这里登记一行。
// 覆盖两个模块:画布(canvas,脚本节点分镜引擎 + 侧边 Agent)与工作流(workflow,剧本人生管线)。
import {
  CHARACTERS_SYSTEM,
  CRITIQUE_SYSTEM,
  REVISE_SYSTEM,
  SCENE_IMAGE_SYSTEM,
  SCRIPT_SYSTEM,
  WORKFLOW_CHAT_SYSTEM,
} from "@/lib/workflow/prompts"
import {
  ASSET_IMAGE_SYSTEM,
  ASSET_SYSTEM,
  COMPOSE_SYSTEM,
  CRITIQUE_SYSTEM as CANVAS_CRITIQUE_SYSTEM,
  REF_RULES,
  REVISE_SYSTEM as CANVAS_REVISE_SYSTEM,
  SHOT_SYSTEM,
} from "@/lib/script/prompts"
import { AGENT_BASE_SYSTEM } from "@/lib/agent/system-prompt"
import { STYLE_PACK_SPECS } from "@/lib/video-dsl/style-packs"
import type { StylePack } from "@/lib/video-dsl/schema"

export interface PromptEntry {
  /// 唯一键(也是 PromptOverride 的主键),如 workflow.script.system
  key: string
  /// 所属模块:画布(脚本节点 + 侧边 Agent)/ 工作流(剧本人生管线)。管理页按它分页签
  module: "canvas" | "workflow"
  /// 管理页显示名
  label: string
  /// 分组标题
  group: string
  /// 一句话:这段提示词在哪个环节起作用、调它影响什么
  description: string
  /// 正文里可用的 {{变量}}。覆盖时漏写变量不报错,但管理页会提醒
  variables: string[]
  defaultBody: string
}

/// 风格包里可调的三个文字字段(imageModel 等结构字段不进管理页,那是代码的事)
export const STYLE_TEXT_FIELDS = ["tone", "imageDirection", "characterSheetDirection"] as const
export type StyleTextField = (typeof STYLE_TEXT_FIELDS)[number]

export const styleFieldKey = (style: StylePack, field: StyleTextField) => `style.${style}.${field}`

const STYLE_FIELD_META: Record<StyleTextField, { label: string; description: string }> = {
  tone: { label: "文案口吻", description: "拼进「写剧本 / 修订」的 {{tone}} —— 决定台词像谁说话。" },
  imageDirection: {
    label: "配图方向",
    description: "每张场景图提示词的开头(画风底座 + 禁令)。画面「不对味」先调这里。",
  },
  characterSheetDirection: {
    label: "定妆图方向",
    description: "生成角色定妆图时的画风指令(中性姿势/干净背景 + 底座)。",
  },
}

function styleEntries(): PromptEntry[] {
  return (Object.keys(STYLE_PACK_SPECS) as StylePack[]).flatMap((style) =>
    STYLE_TEXT_FIELDS.map((field) => ({
      key: styleFieldKey(style, field),
      module: "workflow" as const,
      label: STYLE_FIELD_META[field].label,
      group: `风格包 · ${STYLE_PACK_SPECS[style].label}`,
      description: STYLE_FIELD_META[field].description,
      variables: [],
      defaultBody: STYLE_PACK_SPECS[style][field],
    })),
  )
}

export const PROMPT_REGISTRY: PromptEntry[] = [
  /* ───────── 画布模块(脚本节点分镜引擎 + 侧边 Agent)───────── */
  {
    key: "canvas.agent.system",
    module: "canvas",
    label: "Agent 人设",
    group: "画布 · 侧边 Agent",
    description:
      "侧边 Agent 的基础人格(定位边界/技巧库纪律/工作方式)。节点快照、「/」技巧、自定指令由系统另行拼接。",
    variables: [],
    defaultBody: AGENT_BASE_SYSTEM,
  },
  {
    key: "canvas.asset.system",
    module: "canvas",
    label: "① 资产设计",
    group: "画布 · 脚本节点分镜引擎",
    description: "剧本 → 资产表(人物/场景/道具的规范名 + 可画的外观设定)。资产名和外观质量的源头。",
    variables: [],
    defaultBody: ASSET_SYSTEM,
  },
  {
    key: "canvas.shots.system",
    module: "canvas",
    label: "② 分镜导演",
    group: "画布 · 脚本节点分镜引擎",
    description: "剧本 + 资产表 → 分镜(4–15 秒硬约束/景别节奏/运镜)。镜头切法不对味先调这里。",
    variables: [],
    defaultBody: SHOT_SYSTEM,
  },
  {
    key: "canvas.critique.system",
    module: "canvas",
    label: "③ 审片校对",
    group: "画布 · 脚本节点分镜引擎",
    description: "分镜的验收清单(资产名漂移/景别单调/因果断裂/时长)。想自动拦某类毛病,往清单加。",
    variables: [],
    defaultBody: CANVAS_CRITIQUE_SYSTEM,
  },
  {
    key: "canvas.revise.system",
    module: "canvas",
    label: "④ 修订",
    group: "画布 · 脚本节点分镜引擎",
    description: "按审片意见修订分镜(输出全量 shots)。",
    variables: [],
    defaultBody: CANVAS_REVISE_SYSTEM,
  },
  {
    key: "canvas.assetImage.system",
    module: "canvas",
    label: "⑤ 资产生图提示词",
    group: "画布 · 脚本节点分镜引擎",
    description: "为每个资产写定妆图/场景图/道具图的生图提示词(反塑料手艺/版面规范)。定妆质感看这里。",
    variables: [],
    defaultBody: ASSET_IMAGE_SYSTEM,
  },
  {
    key: "canvas.compose.system",
    module: "canvas",
    label: "⑥ 合成最终提示词",
    group: "画布 · 脚本节点分镜引擎",
    description: "每镜合成分镜图提示词 + 视频分段提示词(风格锁/镜间连续性/禁与约束)。成片一致性看这里。",
    variables: [],
    defaultBody: COMPOSE_SYSTEM,
  },
  {
    key: "canvas.refRules",
    module: "canvas",
    label: "参考图使用规则",
    group: "画布 · 脚本节点分镜引擎",
    description: "拼进每条视频提示词的固定块:角色/场景/道具参考图各参考什么、不参考什么。",
    variables: [],
    defaultBody: REF_RULES,
  },

  /* ───────── 工作流模块(剧本人生管线)───────── */
  {
    key: "workflow.chat.system",
    module: "workflow",
    label: "对话 Agent 人设",
    group: "工作流 · 对话",
    description:
      "左栏 Agent 的 SYSTEM(工作方式/三个工具的纪律/改稿手艺)。这一集的现状由系统另行拼接,不在此内。",
    variables: [],
    defaultBody: WORKFLOW_CHAT_SYSTEM,
  },
  {
    key: "workflow.script.system",
    module: "workflow",
    label: "写剧本",
    group: "工作流 · 制作管线",
    description: "主题 → 分幕剧本(钩子/冷开场/show-don't-tell/收尾)。台词质量的第一杠杆。",
    variables: ["tone", "targetSeconds"],
    defaultBody: SCRIPT_SYSTEM,
  },
  {
    key: "workflow.critique.system",
    module: "workflow",
    label: "自评",
    group: "工作流 · 制作管线",
    description: "剧本写完后的验收清单(9 条)。想让某类毛病被自动拦下,往清单里加。",
    variables: [],
    defaultBody: CRITIQUE_SYSTEM,
  },
  {
    key: "workflow.revise.system",
    module: "workflow",
    label: "修订",
    group: "工作流 · 制作管线",
    description: "按自评意见改剧本(只改被指出处、id 保持)。",
    variables: ["tone"],
    defaultBody: REVISE_SYSTEM,
  },
  {
    key: "workflow.characters.system",
    module: "workflow",
    label: "抽角色",
    group: "工作流 · 制作管线",
    description: "从剧本抽反复出场的角色并写外观(瑕疵锚点/逐字复制条款)。定妆质量看这里。",
    variables: [],
    defaultBody: CHARACTERS_SYSTEM,
  },
  {
    key: "workflow.sceneImage.system",
    module: "workflow",
    label: "分镜画面",
    group: "工作流 · 制作管线",
    description: "为每幕写画面描述(景别机位语法/相邻幕景别必须变化/画台词点到的瞬间)。",
    variables: [],
    defaultBody: SCENE_IMAGE_SYSTEM,
  },
  ...styleEntries(),
]

const BY_KEY = new Map(PROMPT_REGISTRY.map((e) => [e.key, e]))

export function promptEntry(key: string): PromptEntry | undefined {
  return BY_KEY.get(key)
}

/// {{name}} 插值。未提供的变量**原样保留**(不报错):覆盖正文里写错变量名时,
/// 产出里会直接看到 {{typo}},比静默吞掉好排查;管理页另有漏变量提醒。
export function renderPromptTemplate(body: string, vars: Record<string, string> = {}): string {
  return body.replace(/\{\{(\w+)\}\}/g, (raw, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? vars[name] : raw,
  )
}
