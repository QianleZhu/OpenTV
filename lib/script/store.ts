// 脚本节点分镜生成的持久化(Storyboard 表)。服务端专用。
// 关键:生成在服务端「分离执行」——startStoryboard 先写 running 并立即返回,
// 生成在响应返回后继续跑并把结果写库(持久 Node 进程)。因此客户端中途离开也不丢、
// 回来能看到「生成中」或已完成结果;节点不再把结果塞进画布图 blob(避免与自动保存抢写)。

import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/db"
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
  }
}

export async function getStoryboard(projectId: string, nodeId: string): Promise<StoryboardRecord | null> {
  const row = await prisma.storyboard.findUnique({ where: { projectId_nodeId: { projectId, nodeId } } })
  return row ? toRecord(row) : null
}

/// 追加一个资产(读-改-写,避免与整块 assets 写抢覆盖)。
export async function addAsset(projectId: string, nodeId: string, asset: ScriptAsset): Promise<void> {
  const row = await prisma.storyboard.findUnique({ where: { projectId_nodeId: { projectId, nodeId } } })
  if (!row) throw new Error("分镜记录不存在")
  const assets = [...((row.assets as ScriptAsset[] | null) ?? []), asset]
  await prisma.storyboard.update({
    where: { projectId_nodeId: { projectId, nodeId } },
    data: { assets: assets as unknown as Prisma.InputJsonValue },
  })
}

/// 精准更新单个分镜(读-改-写)。阶段3 合成提示词并发写回时用,避免整块 shots 抢覆盖。
export async function patchShot(
  projectId: string,
  nodeId: string,
  shotId: string,
  patch: Partial<Shot>,
): Promise<void> {
  const row = await prisma.storyboard.findUnique({ where: { projectId_nodeId: { projectId, nodeId } } })
  if (!row) throw new Error("分镜记录不存在")
  const shots = ((row.shots as Shot[] | null) ?? []).map((s) => (s.id === shotId ? { ...s, ...patch } : s))
  await prisma.storyboard.update({
    where: { projectId_nodeId: { projectId, nodeId } },
    data: { shots: shots as unknown as Prisma.InputJsonValue },
  })
}

/// 删除一个资产(读-改-写)。
export async function deleteAsset(projectId: string, nodeId: string, assetId: string): Promise<void> {
  const row = await prisma.storyboard.findUnique({ where: { projectId_nodeId: { projectId, nodeId } } })
  if (!row) throw new Error("分镜记录不存在")
  const assets = ((row.assets as ScriptAsset[] | null) ?? []).filter((a) => a.id !== assetId)
  await prisma.storyboard.update({
    where: { projectId_nodeId: { projectId, nodeId } },
    data: { assets: assets as unknown as Prisma.InputJsonValue },
  })
}

/// 精准更新单个资产(读-改-写,避免与整块 assets 写抢覆盖)。生图/上传/改名都走这里。
export async function patchAsset(
  projectId: string,
  nodeId: string,
  assetId: string,
  patch: Partial<ScriptAsset>,
): Promise<ScriptAsset[]> {
  const row = await prisma.storyboard.findUnique({ where: { projectId_nodeId: { projectId, nodeId } } })
  if (!row) throw new Error("分镜记录不存在")
  const assets = ((row.assets as ScriptAsset[] | null) ?? []).map((a) =>
    a.id === assetId ? { ...a, ...patch } : a,
  )
  await prisma.storyboard.update({
    where: { projectId_nodeId: { projectId, nodeId } },
    data: { assets: assets as unknown as Prisma.InputJsonValue },
  })
  return assets
}

/// 编辑落库:更新提供的字段(阶段 / 分镜 / 资产)。工作台改分镜、切阶段都走这里。
export async function patchStoryboard(
  projectId: string,
  nodeId: string,
  patch: { stage?: number; shots?: Shot[]; assets?: ScriptAsset[] },
): Promise<void> {
  const data: Prisma.StoryboardUpdateInput = {}
  if (typeof patch.stage === "number") data.stage = patch.stage
  if (patch.shots) data.shots = patch.shots as unknown as Prisma.InputJsonValue
  if (patch.assets) data.assets = patch.assets as unknown as Prisma.InputJsonValue
  if (Object.keys(data).length === 0) return
  await prisma.storyboard.update({ where: { projectId_nodeId: { projectId, nodeId } }, data })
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
