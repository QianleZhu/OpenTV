// 项目创建的领域逻辑：输入校验、slug 生成、预置封面池、唯一冲突重试。
// 与 user-provisioning 的 handle 分配同一思路：候选列表 + P2002 冲突降级。

import { z } from "zod"

export const createProjectSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "项目名称不能为空")
    .max(60, "项目名称不能超过 60 个字符"),
  topic: z
    .string()
    .trim()
    .max(200, "简介不能超过 200 个字符")
    .optional(),
  /// 产品形态;缺省 canvas（新架构默认无限画布）。见 docs/specs/2026-07-24-canvas-dual-form-architecture.md
  kind: z.enum(["canvas", "workflow"]).default("canvas"),
})

export type CreateProjectInput = z.infer<typeof createProjectSchema>

/// 预置封面池（D1：上传自定义封面留到以后，复用头像管线即可）
export const PRESET_COVERS = [
  "/project-covers/google-engineer.png",
  "/project-covers/ai-grad.png",
  "/project-covers/deep-sea.png",
  "/project-covers/song-food.png",
  "/project-covers/cyber-commute.png",
] as const

export function pickCover(): string {
  return PRESET_COVERS[Math.floor(Math.random() * PRESET_COVERS.length)]
}

const MAX_SLUG_LENGTH = 48

function normalizeSlugPart(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/^-+|-+$/g, "")
    .replace(/-+/g, "-")
}

/// slug 候选：名称直译 → 名称+用户后缀 → 纯用户派生兜底（中文名 normalize 后为空时直接走兜底）
export function buildProjectSlugCandidates(name: string, userId: string) {
  const suffix = normalizeSlugPart(userId).slice(-6) || "proj"
  const base = normalizeSlugPart(name).slice(0, MAX_SLUG_LENGTH)
  const fallback = `p-${suffix}`

  const withSuffix = base
    ? `${base.slice(0, MAX_SLUG_LENGTH - suffix.length - 1)}-${suffix}`
    : fallback
  const timestamped = `${fallback}-${base ? base.slice(0, 8) : "new"}`

  return [...new Set([base || fallback, withSuffix, timestamped])]
}

/// 工作台/项目页消费的项目摘要（服务端查询后传给客户端组件的形状）
export type ProjectStatus = "active" | "draft" | "paused"

export type ProjectSummary = {
  id: string
  name: string
  topic: string | null
  cover: string | null
  status: ProjectStatus
  styleTags: string[]
  updatedAt: string
}

const PROJECT_STATUSES: readonly ProjectStatus[] = ["active", "draft", "paused"]

export function toProjectStatus(value: string): ProjectStatus {
  return PROJECT_STATUSES.includes(value as ProjectStatus)
    ? (value as ProjectStatus)
    : "draft"
}

/// 相对时间展示（服务端格式化，避免水合不一致）
export function formatRelativeTime(date: Date, now: Date = new Date()): string {
  const diffMs = now.getTime() - date.getTime()
  const minutes = Math.floor(diffMs / 60_000)
  if (minutes < 1) return "刚刚"
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days} 天前`
  const weeks = Math.floor(days / 7)
  if (weeks < 5) return `${weeks} 周前`
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

export type ProjectCreationDatabase = {
  project: {
    create(args: unknown): Promise<{ id: string; name: string; slug: string }>
  }
}

export type ProjectCreationData = {
  organizationId: string
  name: string
  topic: string | undefined
  cover: string
  createdById: string
  kind: "canvas" | "workflow"
}

function isSlugConflict(error: unknown) {
  if (!error || typeof error !== "object" || !("code" in error)) return false
  if (error.code !== "P2002") return false
  const metadata = "meta" in error ? error.meta : undefined
  if (!metadata || typeof metadata !== "object" || !("target" in metadata)) {
    return false
  }
  const target = metadata.target
  return Array.isArray(target)
    ? target.some((field) => String(field).includes("slug"))
    : String(target).includes("slug")
}

/// 依次尝试 slug 候选创建项目；同组织唯一冲突（P2002）时降级到下一个候选
export async function createProjectWithUniqueSlug(
  data: ProjectCreationData,
  slugCandidates: string[],
  database: ProjectCreationDatabase,
) {
  for (const slug of slugCandidates) {
    try {
      return await database.project.create({
        data: {
          organizationId: data.organizationId,
          name: data.name,
          slug,
          topic: data.topic,
          cover: data.cover,
          createdById: data.createdById,
          kind: data.kind,
        },
        select: { id: true, name: true, slug: true },
      })
    } catch (error) {
      if (!isSlugConflict(error)) throw error
    }
  }

  throw new Error("无法为项目分配唯一标识,请重试")
}
