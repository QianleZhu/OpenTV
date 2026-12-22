// 导出素材包(zip):插画 + 分句台词 + SRT 字幕。
//
// 给「不用 AI 配音,去剪映自己配」的工作流:画面和文案由我们产,声音和节奏由人控。
// 包里有什么:
//   images/01.png…   每幕插画(按幕序号命名,剪映里按顺序拖上轨道就行)
//   台词.txt          一行一句 —— 直接整段贴进剪映「文本朗读」,或照着念
//   剧本.txt          结构化(幕/钩子/对应插画),自己排轨道时当对照表
//   字幕.srt          按当前时间轴估算的字幕(如果沿用我们的节奏,剪映可直接导入;
//                     自己配音后节奏变了就别用它,用剪映的「识别字幕」)
//
// 为什么不放已生成的 TTS 音频:这条路线的前提就是不要 AI 配音;要 AI 音频的话
// 在站内预览/导出成片即可。
import { exportZip, type ZipAsset } from "@/lib/media/export-zip"
import { NextRequest } from "next/server"
import { requireProjectAccess } from "@/lib/projects/access"
import { getEpisode, getOrCreateShow } from "@/lib/workflow/store"
import { compile, type Timeline } from "@/lib/video-dsl/compile"
import type { VideoDoc } from "@/lib/video-dsl/schema"

type Ctx = { params: Promise<{ projectId: string; episodeId: string }> }

export async function GET(request: NextRequest, { params }: Ctx) {
  const { projectId, episodeId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  const [episode, show] = await Promise.all([
    getEpisode(projectId, episodeId),
    getOrCreateShow(projectId),
  ])
  if (!episode) return Response.json({ error: "集不存在" }, { status: 404 })
  if (episode.doc.scenes.length === 0) {
    return Response.json({ error: "这一集还没有内容,没什么可导出的" }, { status: 400 })
  }

  // 下载前校验权限和素材状态，便于页面展示错误。
  if (request.nextUrl.searchParams.has("check")) return new Response(null, { status: 204 })
  const assets: ZipAsset[] = []
  const notes: Record<string, string> = {}
  const doc = episode.doc
  const missing: string[] = []

  // ── 插画:按幕序号命名。逐张从 OSS 拉下来打进包,单张失败不挡整包 ──
  for (const [i, scene] of doc.scenes.entries()) {
    if (!scene.imageUrl) {
      missing.push(`第 ${i + 1} 幕没有插画`)
      continue
    }
    const ext = scene.imageUrl.match(/\.(png|jpe?g|webp)(\?|$)/i)?.[1]?.toLowerCase() ?? "png"
    assets.push({ name: "images/" + `${String(i + 1).padStart(2, "0")}.${ext === "jpeg" ? "jpg" : ext}`, url: scene.imageUrl, label: `第 ${i + 1} 幕插画` })
  }

  // ── 台词.txt:一行一句,直接贴进剪映 ──
  const flatLines = doc.scenes.flatMap((s) => s.lines.map((l) => l.text.trim()).filter(Boolean))
  notes["台词.txt"] = flatLines.join("\n") + "\n"

  // ── 剧本.txt:结构化对照表 ──
  notes["剧本.txt"] = buildScript(doc)

  // ── 字幕.srt:按当前时间轴(配音实测或字数估算) ──
  const timeline = compile(doc, { aspect: show.aspect, style: show.style })
  notes["字幕.srt"] = buildSrt(timeline)

  const filename = `${(doc.title || "素材包").replace(/[\\/:*?"<>|]/g, "_")}-素材包.zip`

  return new Response(exportZip(assets, notes, missing, request.signal), {
    headers: {
      "Content-Type": "application/zip",
      // 中文文件名走 RFC 5987 的 filename*,再给个 ASCII 兜底
      "Content-Disposition": `attachment; filename="export.zip"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "no-store",
    },
  })
}

function buildScript(doc: VideoDoc): string {
  const out: string[] = [`《${doc.title || "未命名"}》`, ""]
  doc.scenes.forEach((scene, i) => {
    const no = String(i + 1).padStart(2, "0")
    if (scene.kind === "hook") {
      out.push(`【第 ${no} 幕 · 开场钩子】${scene.imageUrl ? `(插画 images/${no}.*)` : "(无插画)"}`)
      out.push(`  大字:${scene.headline || "(空)"}`)
    } else {
      out.push(`【第 ${no} 幕】${scene.imageUrl ? `(插画 images/${no}.*)` : "(无插画)"}`)
      for (const line of scene.lines) {
        if (line.text.trim()) out.push(`  - ${line.text.trim()}`)
      }
    }
    out.push("")
  })
  return out.join("\n")
}

/// SRT:序号 / 起止时间 / 文本。时间来自编译后的时间轴 —— 有配音就是实测节奏,
/// 没配音是字数估算。用户在剪映里自己配音后节奏会变,这份就只当参考。
function buildSrt(timeline: Timeline): string {
  const blocks: string[] = []
  let no = 0
  for (const scene of timeline.scenes) {
    for (const line of scene.lines) {
      if (!line.text.trim()) continue
      no++
      const from = framesToSrt(line.fromFrame, timeline.fps)
      const to = framesToSrt(line.fromFrame + line.durationInFrames, timeline.fps)
      blocks.push(`${no}\n${from} --> ${to}\n${line.text.trim()}\n`)
    }
  }
  return blocks.join("\n")
}

function framesToSrt(frame: number, fps: number): string {
  const totalMs = Math.round((frame / fps) * 1000)
  const h = Math.floor(totalMs / 3600000)
  const m = Math.floor((totalMs % 3600000) / 60000)
  const s = Math.floor((totalMs % 60000) / 1000)
  const ms = totalMs % 1000
  const pad = (n: number, w = 2) => String(n).padStart(w, "0")
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms, 3)}`
}
