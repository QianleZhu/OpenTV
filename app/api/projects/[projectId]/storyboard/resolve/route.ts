// POST = 悬挂生成任务对账:拿持久化的 taskId 问供应商真实状态。
//
// 为什么需要:生成路由是「提交任务 → 在请求里轮询到完成 → 落库」,如果那次 HTTP 请求
// 死了(dev 热重载、进程重启、网关掐连接),任务就成了孤儿 —— 标记一直挂着,界面一直
// 转圈,结果没人收。客户端轮询(storyboard-store)看到「有标记但自己没在等」的格子,
// 就打这里对一次账:
//   completed → 转存 OSS、写回 url、清标记(把孤儿任务的结果收回来,钱没白花)
//   failed    → 清标记 + 退积分(镜像计费装饰器 pollTask 失败的处理)
//   running   → 原样返回,界面继续转(这是真实的「还在生成」,不是猜的)
//
// 幂等 & 竞态:原提交请求可能还活着并率先写回 —— 动手前重读一次记录,按任务号确认归属。
import { NextResponse } from "next/server"
import { getConfiguredProvider } from "@/lib/ai/providers/registry"
import { withProjectAi } from "@/lib/credentials/route"
import { refundByTaskId } from "@/lib/credits/store"
import { persistToOss } from "@/lib/script/asset-image"
import {
  IMAGE_GENERATING_WINDOW_MS,
  VIDEO_GENERATING_WINDOW_MS,
  isGenerating,
} from "@/lib/script/generating"
import { getStoryboard, patchAsset, patchShot } from "@/lib/script/store"
import { persistVideo } from "@/lib/script/video"
import type { StoryboardRecord } from "@/lib/script/types"

type Kind = "asset" | "frame" | "video"

/// 三类实体的读写差异收敛在这一张表里
function pick(record: StoryboardRecord, kind: Kind, id: string) {
  if (kind === "asset") {
    const a = record.assets.find((x) => x.id === id)
    return a ? { at: a.generatingAt, taskId: a.generatingTaskId, url: a.imageUrl } : null
  }
  const s = record.shots.find((x) => x.id === id)
  if (!s) return null
  return kind === "frame"
    ? { at: s.frameGeneratingAt, taskId: s.frameTaskId, url: s.frameUrl }
    : { at: s.videoGeneratingAt, taskId: s.videoTaskId, url: s.videoUrl }
}

export const POST = withProjectAi(async (request, { projectId }) => {
  const body = (await request.json().catch(() => null)) as
    | { nodeId?: string; kind?: string; id?: string }
    | null
  const nodeId = body?.nodeId?.trim()
  const id = body?.id?.trim()
  const kind = body?.kind as Kind | undefined
  if (!nodeId || !id || !kind || !["asset", "frame", "video"].includes(kind))
    return NextResponse.json({ error: "缺少 nodeId / kind / id" }, { status: 400 })

  const record = await getStoryboard(projectId, nodeId)
  const entity = record ? pick(record, kind, id) : null
  if (!record || !entity) return NextResponse.json({ error: "实体不存在" }, { status: 404 })

  // 对账期间可能重新生成，清理和写回都必须匹配原任务。
  const assetExpected = { generatingAt: entity.at, generatingTaskId: entity.taskId }
  const shotExpected = kind === "frame"
    ? { frameGeneratingAt: entity.at, frameTaskId: entity.taskId }
    : { videoGeneratingAt: entity.at, videoTaskId: entity.taskId }
  const clear = async () => {
    if (kind === "asset") await patchAsset(projectId, nodeId, id, { generatingAt: null, generatingTaskId: null }, assetExpected)
    else if (kind === "frame") await patchShot(projectId, nodeId, id, { frameGeneratingAt: null, frameTaskId: null }, shotExpected)
    else await patchShot(projectId, nodeId, id, { videoGeneratingAt: null, videoTaskId: null }, shotExpected)
  }
  const writeUrl = async (url: string) => {
    if (kind === "asset")
      await patchAsset(projectId, nodeId, id, { imageUrl: url, generatingAt: null, generatingTaskId: null }, assetExpected)
    else if (kind === "frame")
      await patchShot(projectId, nodeId, id, { frameUrl: url, frameGeneratingAt: null, frameTaskId: null }, shotExpected)
    else await patchShot(projectId, nodeId, id, { videoUrl: url, videoGeneratingAt: null, videoTaskId: null }, shotExpected)
  }
  const ok = (payload: Record<string, unknown>) =>
    NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } })

  const windowMs = kind === "video" ? VIDEO_GENERATING_WINDOW_MS : IMAGE_GENERATING_WINDOW_MS
  if (!entity.taskId && !isGenerating(entity.at, windowMs)) {
    // 标记不在或已过窗口:过期残留顺手清掉,别让下一轮再来问
    if (entity.at || entity.taskId) await clear()
    return ok({ status: entity.url ? "done" : "idle", url: entity.url ?? null })
  }

  if (!entity.taskId) {
    // 有标记没 taskId:要么提交方还没走到创建任务那步(给 60s 宽限),要么是没法对账的
    // 老格式孤儿标记 —— 清掉。真还在跑的话,原请求完成时自会写回 url,不依赖这个标记。
    const age = Date.now() - Date.parse(entity.at!)
    if (age > 60_000) {
      await clear()
      return ok({ status: "idle", url: null })
    }
    return ok({ status: "running" })
  }

  const gateway = getConfiguredProvider()?.gateway()
  if (!gateway) return ok({ status: "running" }) // 查不了别乱清(比如没配密钥的成员在看)

  let task
  try {
    task = await gateway.getTask(entity.taskId)
  } catch {
    // 网络抖动/任务过老被供应商清了:窗口内先按 running 返回(过窗时上面的分支会清)
    return ok({ status: "running" })
  }

  if (task.status === "completed") {
    const raw = task.results?.[0]
    if (!raw) {
      await clear()
      return ok({ status: "failed", error: "任务完成但未返回结果" })
    }
    // 同一任务仍挂在记录上时，已有 URL 属于上次生成。
    const fresh = await getStoryboard(projectId, nodeId)
    const current = fresh && pick(fresh, kind, id)
    if (current?.taskId !== entity.taskId) {
      if (current?.taskId) return ok({ status: "running" })
      return ok({ status: current?.url ? "done" : "idle", url: current?.url ?? null })
    }
    const url = kind === "video" ? await persistVideo(projectId, raw) : await persistToOss(projectId, raw)
    await writeUrl(url)
    return ok({ status: "done", url })
  }

  if (task.status === "failed") {
    await clear()
    // 按任务 ID 找到原流水，退回已经扣除的站内积分。
    await refundByTaskId(entity.taskId).catch((e) => console.error("[resolve] 退积分失败", e))
    return ok({ status: "failed", error: task.error?.message ?? "生成任务失败" })
  }

  return ok({ status: "running", progress: task.progress ?? null })
})
