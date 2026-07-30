// 项目创建的领域逻辑。
//
// 刻意做得很薄:新建不问名字、不问简介、不选封面——点一下就进去,名字回头在里面改。
// 所以这里既没有 slug 生成/冲突重试(路由一律用 id),也没有封面池和状态机。

import { z } from "zod"

/// 产品形态:画布(创作)| 工作流(量产)。见 docs/specs/2026-07-24-canvas-dual-form-architecture.md
export const PROJECT_KINDS = ["canvas", "workflow"] as const
export type ProjectKind = (typeof PROJECT_KINDS)[number]

/// 新建项目的唯一入参就是形态;名字用默认值,进去再改
export const createProjectSchema = z.object({
  kind: z.enum(PROJECT_KINDS).default("canvas"),
})

export type CreateProjectInput = z.infer<typeof createProjectSchema>

const DEFAULT_NAME: Record<ProjectKind, string> = {
  canvas: "未命名的画布",
  workflow: "未命名的工作流",
}

export function defaultProjectName(kind: ProjectKind): string {
  return DEFAULT_NAME[kind]
}

export function isProjectKind(value: unknown): value is ProjectKind {
  return typeof value === "string" && (PROJECT_KINDS as readonly string[]).includes(value)
}

/// 工作台消费的项目摘要(服务端查好传给客户端组件的形状)。
/// 没有封面/状态/标签:卡片预览先用骨架占位,等真有产出物(首帧/成片)再决定拿什么当封面。
export type ProjectSummary = {
  id: string
  name: string
  kind: ProjectKind
  updatedAt: string
}
