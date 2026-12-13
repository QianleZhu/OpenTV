// 节目 / 集 的数据访问。
//
// 分层(2026-07-31 定的,见 docs/specs/2026-07-29-production-pipeline-design.md):
//   项目(kind=workflow) = 一档节目 —— Workflow 表存节目设定(画幅/风格/音色/角色库)
//   Episode              = 一集      —— 视频文档 + 该集的 Agent 对话
//
// 「切换会话 = 切换集数」:会话不是独立实体,消息直接挂在集上,没有 session 这层。
import "server-only"

import type { PrismaClient } from "@prisma/client"
import { prisma as defaultPrisma } from "@/lib/db"
import {
  defaultVideoDoc,
  parseVideoDoc,
  showSettingsSchema,
  type ShowSettings,
  type VideoDoc,
} from "@/lib/video-dsl/schema"

type Db = PrismaClient | Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0]

/* ── 节目设定 ── */

/// 读节目设定;没有就按默认建一份(第一次打开工作流项目时会走到)。
export async function getOrCreateShow(
  projectId: string,
  db: Db = defaultPrisma,
): Promise<ShowSettings> {
  const row = await db.workflow.findUnique({ where: { projectId } })
  if (row) return toSettings(row)

  // 首次打开同一节目时允许两个请求同时走到这里。
  await db.workflow.createMany({ data: [{ projectId }], skipDuplicates: true })
  const created = await db.workflow.findUniqueOrThrow({ where: { projectId } })
  return toSettings(created)
}

/// 只更新给到的字段(局部更新)—— 前端改一个画幅不该把音色一起覆盖掉。
export async function updateShow(
  projectId: string,
  patch: Partial<ShowSettings>,
  db: Db = defaultPrisma,
): Promise<ShowSettings> {
  const merged = showSettingsSchema.partial().parse(patch)
  const row = await db.workflow.upsert({
    where: { projectId },
    update: {
      ...(merged.typeId !== undefined ? { typeId: merged.typeId } : {}),
      ...(merged.aspect !== undefined ? { aspect: merged.aspect } : {}),
      ...(merged.style !== undefined ? { style: merged.style } : {}),
      ...(merged.chatModel !== undefined ? { chatModel: merged.chatModel } : {}),
      ...(merged.narrationVoice !== undefined ? { narrationVoice: merged.narrationVoice } : {}),
      ...(merged.hookTemplate !== undefined ? { hookTemplate: merged.hookTemplate } : {}),
      ...(merged.characters !== undefined ? { characters: merged.characters } : {}),
    },
    create: { projectId, ...merged },
  })
  return toSettings(row)
}

/// 库里的值过一遍 schema:枚举字段是 TEXT 存的,脏值(手改过库/老数据)要能兜住,
/// 不能让一个非法的 style 把整页打成 500。
function toSettings(row: {
  typeId: string
  aspect: string
  style: string
  chatModel: string
  narrationVoice: string
  hookTemplate: string
  characters: unknown
}): ShowSettings {
  const parsed = showSettingsSchema.safeParse(row)
  return parsed.success ? parsed.data : showSettingsSchema.parse({})
}

/* ── 集 ── */

export interface EpisodeSummary {
  id: string
  order: number
  title: string
  /// 列表里直接显示进度,不用把整份文档拉出来解析
  sceneCount: number
  lineCount: number
  imageCount: number
  hasAudio: boolean
  updatedAt: string
}

export interface EpisodeDetail extends EpisodeSummary {
  doc: VideoDoc
}

/// 列出一档节目的所有集(按集号)。
export async function listEpisodes(
  projectId: string,
  db: Db = defaultPrisma,
): Promise<EpisodeSummary[]> {
  const rows = await db.episode.findMany({
    where: { projectId },
    orderBy: { order: "asc" },
  })
  return rows.map(summarize)
}

/// 打开某一集。id 不属于该项目时返回 null(顺带就是越权保护)。
export async function getEpisode(
  projectId: string,
  episodeId: string,
  db: Db = defaultPrisma,
): Promise<EpisodeDetail | null> {
  const row = await db.episode.findFirst({ where: { id: episodeId, projectId } })
  if (!row) return null
  return { ...summarize(row), doc: docOf(row.doc, row.title) }
}

/// 新建一集,集号接在最后。
export async function createEpisode(
  projectId: string,
  title?: string,
  db: Db = defaultPrisma,
): Promise<EpisodeDetail> {
  const last = await db.episode.findFirst({
    where: { projectId },
    orderBy: { order: "desc" },
    select: { order: true },
  })
  const order = (last?.order ?? 0) + 1
  const name = title?.trim() || `第 ${order} 集`
  const row = await db.episode.create({
    data: { projectId, order, title: name, doc: defaultVideoDoc(name), docVersion: 2 },
  })
  return { ...summarize(row), doc: docOf(row.doc, row.title) }
}

/// 存文档。乐观锁:baseVersion 对不上就返回 conflict,不覆盖。
export async function saveEpisodeDoc(
  projectId: string,
  episodeId: string,
  doc: VideoDoc,
  baseVersion: string | null | undefined,
  db: Db = defaultPrisma,
): Promise<{ ok: true; version: string } | { ok: false; conflict: true; version: string }> {
  const existing = await db.episode.findFirst({
    where: { id: episodeId, projectId },
    select: { updatedAt: true },
  })
  if (!existing) throw new Error("集不存在")

  if (baseVersion != null && existing.updatedAt.toISOString() !== baseVersion) {
    return { ok: false, conflict: true, version: existing.updatedAt.toISOString() }
  }

  const saved = await db.episode.update({
    where: { id: episodeId },
    // 集标题跟着文档标题走,列表才不用解析 JSON
    data: { doc, docVersion: doc.version, title: doc.title || undefined },
  })
  return { ok: true, version: saved.updatedAt.toISOString() }
}

export async function renameEpisode(
  projectId: string,
  episodeId: string,
  title: string,
  db: Db = defaultPrisma,
): Promise<void> {
  await db.episode.updateMany({ where: { id: episodeId, projectId }, data: { title } })
}

export async function deleteEpisode(
  projectId: string,
  episodeId: string,
  db: Db = defaultPrisma,
): Promise<void> {
  await db.episode.deleteMany({ where: { id: episodeId, projectId } })
}

/* ── 内部 ── */

function summarize(row: {
  id: string
  order: number
  title: string
  doc: unknown
  updatedAt: Date
}): EpisodeSummary {
  const doc = docOf(row.doc, row.title)
  const scenes = doc.scenes
  return {
    id: row.id,
    order: row.order,
    title: row.title || doc.title || `第 ${row.order} 集`,
    sceneCount: scenes.length,
    lineCount: scenes.reduce((n, s) => n + s.lines.length, 0),
    imageCount: scenes.filter((s) => s.imageUrl).length,
    hasAudio: scenes.some((s) => s.lines.some((l) => l.audioUrl)),
    updatedAt: row.updatedAt.toISOString(),
  }
}

/// 坏文档不该把页面打成 500 —— 回落到一份默认文档,用户至少能进来重新生成。
function docOf(raw: unknown, title: string): VideoDoc {
  return parseVideoDoc(raw) ?? defaultVideoDoc(title)
}
