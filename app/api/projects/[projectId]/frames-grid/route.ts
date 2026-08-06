// POST = 视频 → 抽帧宫格图:抽帧 → 缩小拼成一张带时间戳的宫格图 → OSS。
// 纯本地处理(ffmpeg + sharp),不调任何模型、不消耗额度,所以不需要 withProjectAi。
//
// 两种抽帧方式:
//   interval —— 每 N 秒一帧。时间轴均匀,能读出「每个状态持续多久」;缺点是静止镜头
//               会抽出一堆几乎一样的画面,白占格子。
//   smart    —— 走 lib/media/keyframes(感知哈希 dHash + 最远点采样 + 糊帧过滤),
//               挑视觉差异最大的帧,近重复会早停。转场多的视频每一格都是新信息。
//               注意它**可能返回比要求更少的帧**(minHamming 早停:画面本来就没什么变化),
//               这时要如实告诉用户,不能假装抽满了。
//
// 和 /keyframes 的分工:那条路也是智能选帧,但产物是「N 张独立图 URL」给 Agent 当视觉附件;
// 这条路的产物是「一张宫格图」,只占模型 1 个图片槽位(Seedance 图片上限 9 张)。

import { NextRequest, NextResponse } from "next/server"
import { requireProjectAccess } from "@/lib/projects/access"
import { downloadToTemp, extractCandidateFrames } from "@/lib/media/keyframes/ffmpeg"
import { extractKeyframes } from "@/lib/media/keyframes"
import { trimVideoToTemp } from "@/lib/media/trim"
import { composeContactSheet, type SheetFrame } from "@/lib/media/contact-sheet"
import { dedupeLevel } from "@/lib/canvas/node-presets"
import { storageKeys } from "@/lib/storage/keys"

export const runtime = "nodejs"
export const maxDuration = 300

/// 上限 25 格(5×5)。再多每格就小到看不清衣服细节了;超出的帧会被丢掉,
/// 但必须在响应里说明(truncated),不能悄悄截断。
const MAX_FRAMES = 25
/// 帧的抽取宽度:比最大格子宽度(1 格时约 1440)留余量,避免拼接时被放大。
/// 关键帧模块的默认值是 640(只够算指纹),拼宫格必须显式抬高。
const FRAME_WIDTH = 1280
/// 候选帧密度:15s 视频按 4/s 取 60 张候选,才有东西可挑(模块默认 2/s 只有 30 张)
const SMART_CANDIDATE_FPS = 4
/// 穿搭视频只做 15s 以内,超出直接截断(和复刻节点、视频拆解同一个约定)
const DEFAULT_MAX_SECONDS = 15

export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  const body = (await request.json().catch(() => null)) as
    | {
        videoUrl?: string
        mode?: "interval" | "smart"
        intervalSec?: number
        count?: number
        dedupe?: string
        stamp?: boolean
        maxDurationSec?: number
      }
    | null
  const videoUrl = body?.videoUrl?.trim()
  if (!videoUrl || !/^https?:\/\//.test(videoUrl)) {
    return NextResponse.json({ error: "缺少合法的 videoUrl" }, { status: 400 })
  }
  const mode = body?.mode === "smart" ? "smart" : "interval"
  const intervalSec = Math.min(10, Math.max(0.1, Number(body?.intervalSec) || 1))
  const wantCount = Math.min(MAX_FRAMES, Math.max(1, Math.round(Number(body?.count) || 16)))
  const maxDurationSec = Math.min(60, Math.max(1, Number(body?.maxDurationSec) || DEFAULT_MAX_SECONDS))

  const source = await downloadToTemp(videoUrl).catch(() => null)
  if (!source) return NextResponse.json({ error: "视频下载失败" }, { status: 502 })

  let trim: Awaited<ReturnType<typeof trimVideoToTemp>> | null = null
  try {
    // 先统一截到 15s,两种方式都在同一个 15 秒里取样(拆解出的节奏才和复刻用的对得上)
    trim = await trimVideoToTemp(source.path, maxDurationSec)

    let frames: SheetFrame[]
    let truncated = false
    if (mode === "smart") {
      const { minHamming, minGapSec } = dedupeLevel(body?.dedupe)
      frames = await extractKeyframes(trim.path, {
        count: wantCount, // 上限,不是配额:去重后不够就少给
        maxWidth: FRAME_WIDTH,
        candidateFps: SMART_CANDIDATE_FPS,
        minHamming,
        minGapSec,
      })
    } else {
      const all = await extractCandidateFrames(trim.path, { fps: 1 / intervalSec, maxWidth: FRAME_WIDTH })
      frames = all.slice(0, MAX_FRAMES)
      truncated = all.length > frames.length
    }
    if (frames.length === 0) {
      return NextResponse.json({ error: "没抽到任何帧,请检查视频是否可读" }, { status: 422 })
    }

    const sheet = await composeContactSheet(frames, { stamp: body?.stamp !== false })
    const payload = {
      mode,
      cols: sheet.cols,
      rows: sheet.rows,
      width: sheet.width,
      height: sheet.height,
      count: frames.length,
      /// 智能选帧:要了几帧(实际可能更少——画面变化不大时不硬凑)
      requestedCount: mode === "smart" ? wantCount : undefined,
      /// 固定抽帧:抽到的帧多于 25 格上限,后面的被丢了
      truncated,
      /// 源视频超过 15s,只用了前 15 秒
      trimmed: trim.trimmed,
      intervalSec: mode === "interval" ? intervalSec : undefined,
      cells: sheet.cells,
    }
    // 未配 OSS(本地开发)退化为 dataURL,保证功能可用(与 /keyframes、/extract-audio 一致)
    if (!process.env.OSS_BUCKET) {
      return NextResponse.json({ ...payload, url: `data:image/jpeg;base64,${sheet.buffer.toString("base64")}` })
    }
    const { uploadBuffer } = await import("@/lib/storage/upload")
    const url = await uploadBuffer(
      storageKeys.projectAsset(projectId, `grid-${crypto.randomUUID()}.jpg`),
      sheet.buffer,
      { contentType: "image/jpeg", acl: "public-read" },
    )
    return NextResponse.json({ ...payload, url }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    console.error("[frames-grid] 抽帧拼格失败", e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "抽帧失败" }, { status: 500 })
  } finally {
    await trim?.cleanup()
    await source.cleanup()
  }
}
