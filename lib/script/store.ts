import { isDeepStrictEqual } from "node:util"
import { EditConflict, mergeFields } from "@/lib/canvas/merge-fields"
// 脚本节点分镜生成的持久化(Storyboard 表)。服务端专用。
// 关键:生成在服务端「分离执行」——startStoryboard 先写 running 并立即返回,
// 生成在响应返回后继续跑并把结果写库(持久 Node 进程)。因此客户端中途离开也不丢、
// 回来能看到「生成中」或已完成结果;节点不再把结果塞进画布图 blob(避免与自动保存抢写)。

import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/db"
import { publishStoryboard } from "@/lib/canvas/events"
import { generateStoryboard } from "./storyboard"
import type { ScriptAsset, Shot, StoryboardRecord, StoryboardStatus } from "./types"

type Row = {
  status: string
  story: string
  instruction: string | null
  model: string | null
  stage: number
  shots: Prisma.JsonValue
  assets: Prisma.JsonValue
  error: string | null
  updatedAt?: Date
}

function toRecord(row: Row): StoryboardRecord {
  return {
    status: (row.status as StoryboardStatus) ?? "running",
    story: row.story,
    instruction: row.instruction,
    model: row.model,
    stage: row.stage,
    shots: (row.shots as Shot[] | null) ?? [],
    assets: (row.assets as ScriptAsset[] | null) ?? [],
    error: row.error,
    ...(row.updatedAt ? { updatedAt: row.updatedAt.toISOString() } : {}),
  }
}

export async function getStoryboard(projectId: string, nodeId: string): Promise<StoryboardRecord | null> {
  const row = await prisma.storyboard.findUnique({ where: { projectId_nodeId: { projectId, nodeId } } })
  return row ? toRecord(row) : null
}

// 分镜与资产共用一行版本，竞争时只重放指定 ID 上的变化。
async function editItem<T extends Shot | ScriptAsset>(
  projectId: string, nodeId: string, column: "shots" | "assets", id: string,
  action: { add: T } | { patch: Partial<T>; expected?: Partial<T> } | { remove: true },
): Promise<T[]> {
  let base: T | undefined
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await prisma.storyboard.findUnique({ where: { projectId_nodeId: { projectId, nodeId } } })
    if (!row) throw new EditConflict(id, "分镜记录", null)
    const items = (row[column] ?? []) as unknown as T[]
    const current = items.find(item => item.id === id)
    let next: T[]
    if ("add" in action) {
      if (current && isDeepStrictEqual(current, action.add)) return items
      if (current) throw new EditConflict(id, "编号", current)
      next = [...items, action.add]
    } else if ("remove" in action) {
      if (!current) return items
      if (base && !isDeepStrictEqual(base, current)) throw new EditConflict(id, "删除", current)
      next = items.filter(item => item.id !== id)
    } else {
      if (!current) throw new EditConflict(id, "目标", null)
      // 供应商回调必须仍属于当前任务，避免迟到的结果清掉新任务标记。
      for (const [key, value] of Object.entries(action.expected ?? {})) {
        if (Reflect.get(current, key) !== value) throw new EditConflict(id, key, current)
      }
      // 重试始终相对首次读取计算变化，禁止改写稳定编号。
      base ??= current
      const merged = mergeFields(id, base, { ...base, ...action.patch, id }, current)
      next = items.map(item => item.id === id ? merged : item)
    }
    base ??= current
    // 确保连续更新也会推进版本，使旧数组无法覆盖刚提交的结果。
    const updatedAt = new Date(Math.max(Date.now(), row.updatedAt.getTime() + 1))
    const { count } = await prisma.storyboard.updateMany({
      where: { id: row.id, updatedAt: row.updatedAt },
      data: { [column]: next as unknown as Prisma.InputJsonValue, updatedAt },
    })
    if (count) {
      publishStoryboard(projectId, nodeId, updatedAt.toISOString())
      return next
    }
  }
  throw new EditConflict(id, "版本", await getStoryboard(projectId, nodeId))
}

// 按稳定编号追加资产，重复请求不产生副本。
export async function addAsset(projectId: string, nodeId: string, asset: ScriptAsset): Promise<void> {
  await editItem(projectId, nodeId, "assets", asset.id, { add: asset })
}

// 合成任务仅修改对应镜头。
export async function patchShot(projectId: string, nodeId: string, shotId: string, patch: Partial<Shot>, expected?: Partial<Shot>): Promise<void> {
  await editItem<Shot>(projectId, nodeId, "shots", shotId, { patch, expected })
}

// 删除期间资产若被编辑，交由用户重新确认。
export async function deleteAsset(projectId: string, nodeId: string, assetId: string): Promise<void> {
  await editItem<ScriptAsset>(projectId, nodeId, "assets", assetId, { remove: true })
}

// 返回实际写入的资产列表，供工作台同步。
export async function patchAsset(projectId: string, nodeId: string, assetId: string, patch: Partial<ScriptAsset>, expected?: Partial<ScriptAsset>) {
  return editItem<ScriptAsset>(projectId, nodeId, "assets", assetId, { patch, expected })
}

/// 编辑落库:更新提供的字段(阶段 / 分镜 / 资产)。提供 baseVersion 时按版本条件更新，防止旧数组覆盖。
export async function patchStoryboard(
  projectId: string,
  nodeId: string,
  patch: { stage?: number; shots?: Shot[]; assets?: ScriptAsset[]; baseVersion?: string },
): Promise<void> {
  const data: Prisma.StoryboardUpdateInput = {}
  if (typeof patch.stage === "number") data.stage = patch.stage
  if (patch.shots) data.shots = patch.shots as unknown as Prisma.InputJsonValue
  if (patch.assets) data.assets = patch.assets as unknown as Prisma.InputJsonValue
  if (Object.keys(data).length === 0) return
  if (patch.baseVersion) {
    const baseTime = Date.parse(patch.baseVersion)
    if (!Number.isFinite(baseTime)) throw new EditConflict(nodeId, "版本", await getStoryboard(projectId, nodeId))
    const updatedAt = new Date(Math.max(Date.now(), baseTime + 1))
    const { count } = await prisma.storyboard.updateMany({
      where: { projectId, nodeId, updatedAt: new Date(patch.baseVersion) },
      data: { ...data, updatedAt },
    })
    if (!count) throw new EditConflict(nodeId, "版本", await getStoryboard(projectId, nodeId))
    publishStoryboard(projectId, nodeId, updatedAt.toISOString())
    return
  }
  const saved = await prisma.storyboard.update({ where: { projectId_nodeId: { projectId, nodeId } }, data })
  publishStoryboard(projectId, nodeId, saved.updatedAt.toISOString())
}

/// 开始生成:写 running 记录并「分离执行」实际生成(不 await),立即返回 running 记录。
export async function startStoryboard(
  projectId: string,
  nodeId: string,
  input: {
    script: string
    instruction?: string
    model?: string
    skills?: { script?: string[]; shots?: string[]; image?: string[] }
  },
): Promise<StoryboardRecord> {
  const row = await prisma.storyboard.upsert({
    where: { projectId_nodeId: { projectId, nodeId } },
    update: {
      status: "running",
      story: input.script,
      instruction: input.instruction ?? null,
      model: input.model ?? null,
      stage: 1,
      error: null,
    },
    create: {
      projectId,
      nodeId,
      status: "running",
      story: input.script,
      instruction: input.instruction ?? null,
      model: input.model ?? null,
      stage: 1,
    },
  })
  // 分离执行:生成在响应返回后继续,完成/失败写回本行(不阻塞返回)
  void runJob(projectId, nodeId, input)
  return toRecord(row)
}

async function runJob(
  projectId: string,
  nodeId: string,
  input: {
    script: string
    instruction?: string
    model?: string
    skills?: { script?: string[]; shots?: string[]; image?: string[] }
  },
): Promise<void> {
  try {
    const { assets, shots } = await generateStoryboard(input)
    if (shots.length === 0) {
      await prisma.storyboard.update({
        where: { projectId_nodeId: { projectId, nodeId } },
        data: { status: "error", error: "未能从剧本生成分镜,请补充更多剧情细节" },
      })
      return
    }
    await prisma.storyboard.update({
      where: { projectId_nodeId: { projectId, nodeId } },
      data: {
        status: "done",
        shots: shots as unknown as Prisma.InputJsonValue,
        assets: assets as unknown as Prisma.InputJsonValue,
        error: null,
      },
    })
  } catch (e) {
    console.error("[storyboard] 生成失败", e)
    await prisma.storyboard
      .update({
        where: { projectId_nodeId: { projectId, nodeId } },
        data: { status: "error", error: e instanceof Error ? e.message : "生成失败,请重试" },
      })
      .catch(() => {})
  }
}
