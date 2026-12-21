// POST = 视频 → 音频轨(mp3,取开头 15s)→ OSS。
// 纯本地处理(ffmpeg),不调模型、不消耗额度,所以不需要 withProjectAi。
// 消费方:视频节点「提取音频」→ 拉出一个音频节点 → 接到 AI 视频节点当 audio_urls 参考。

import { NextRequest, NextResponse } from "next/server"
import { requireProjectAccess } from "@/lib/projects/access"
import { downloadToTemp, readVideoDuration } from "@/lib/media/keyframes/ffmpeg"
import { AUDIO_MAX_SECONDS, extractAudio } from "@/lib/media/audio"
import { storageKeys } from "@/lib/storage/keys"

export const runtime = "nodejs"
export const maxDuration = 120

export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  const body = (await request.json().catch(() => null)) as { videoUrl?: string; seconds?: number; purpose?: "edit" } | null
  const videoUrl = body?.videoUrl?.trim()
  if (!videoUrl || !/^https?:\/\//.test(videoUrl)) {
    return NextResponse.json({ error: "缺少合法的 videoUrl" }, { status: 400 })
  }
  const seconds = Math.min(AUDIO_MAX_SECONDS, Math.max(1, Number(body?.seconds) || AUDIO_MAX_SECONDS))

  const video = await downloadToTemp(videoUrl).catch(() => null)
  if (!video) return NextResponse.json({ error: "视频下载失败" }, { status: 502 })

  try {
    // 原声轨保留完整源时间，供裁剪后继续回拉入点。模型参考音频仍限制为 15 秒。
    const duration = body?.purpose === "edit" ? await readVideoDuration(video.path) : seconds
    const audio = await extractAudio(video.path, { seconds: duration })
    const payload = { seconds: audio.seconds, bytes: audio.buffer.byteLength }
    // 未配 OSS(本地开发)退化为 dataURL,保证功能可用(与 /keyframes、/frames-grid 一致)
    if (!process.env.OSS_BUCKET) {
      return NextResponse.json({ ...payload, url: `data:audio/mpeg;base64,${audio.buffer.toString("base64")}` })
    }
    const { uploadBuffer } = await import("@/lib/storage/upload")
    const url = await uploadBuffer(
      storageKeys.projectAsset(projectId, `audio-${crypto.randomUUID()}.mp3`),
      audio.buffer,
      { contentType: "audio/mpeg", acl: "public-read" },
    )
    return NextResponse.json({ ...payload, url }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    console.error("[extract-audio] 提取失败", e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "提取音频失败" }, { status: 500 })
  } finally {
    await video.cleanup()
  }
}
