// Node 运行时的后台执行器：领取、渲染和上传均在 HTTP 请求之外。
import "server-only"
import { Prisma } from "@prisma/client"
import { setInterval } from "node:timers"
import { prisma } from "@/lib/db"
import { publicUrl } from "@/lib/storage/url"
import { renderEpisodeEdit } from "@/lib/video/render"
import { editDocSchema, type EditDoc } from "./edit-schema"

const leaseMs = 45000
const pollMs = 2500
const globalWorker = globalThis as typeof globalThis & { episodeExportWorker?: ReturnType<typeof setInterval> }

// 只让渲染进程读取项目素材存储或公开资源目录中的图片。
function verifySources(doc: EditDoc) {
  const origin = process.env.OSS_BUCKET || process.env.OSS_CDN_URL ? new URL(publicUrl("")) : null
  for (const track of doc.tracks) {
    for (const clip of track.clips) {
      if (!("asset" in clip) || !clip.asset) continue
      const { url, name } = clip.asset
      const source = URL.canParse(url) ? new URL(url) : null
      const fromStorage = source && origin && source.origin === origin.origin && source.pathname.startsWith(origin.pathname)
      const bundledImage = clip.kind === "image" && /^\/(?!\/)[\w/-]+\.(png|jpe?g|webp|gif)$/i.test(url) && !url.includes("..")
      if (!fromStorage && !bundledImage) throw new Error(`素材「${name}」无法从工作区存储读取，请重新上传后导出`)
    }
  }
}

// 条件更新领取任务；部分唯一索引保证多个进程也只能启动一个渲染。
async function claim() {
  await prisma.episodeExportJob.updateMany({
    where: { status: "running", updatedAt: { lt: new Date(Date.now() - leaseMs) } },
    data: { status: "failed", error: "导出进程已中断，请重试" },
  })
  if (await prisma.episodeExportJob.findFirst({ where: { status: "running" }, select: { id: true } })) return
  const job = await prisma.episodeExportJob.findFirst({
    where: { status: "queued" }, orderBy: { createdAt: "asc" },
    include: { episode: { select: { projectId: true } } },
  })
  if (!job) return
  const startedAt = new Date()
  try {
    const updated = await prisma.episodeExportJob.updateMany({
      where: { id: job.id, status: "queued" },
      data: { status: "running", startedAt },
    })
    if (updated.count) return { job, startedAt }
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error
  }
}

// 渲染器报出的素材 URL 映射回剪辑中的素材名，便于更换失效源。
function describeFailure(error: unknown, doc?: EditDoc) {
  const text = error instanceof Error ? error.message : String(error)
  // 跳过打包、进度和堆栈，优先保留渲染器的原始错误。
  const detail = text.split("\n").find((line) => /Error:|delayRender\(\)|timed out/i.test(line))
  if (detail?.includes("load-noto-sans-sc")) return "中文字幕字体加载超时，请检查渲染包中的 NotoSansSC.ttf"
  const source = doc?.tracks.flatMap((track) => track.clips.flatMap((clip) =>
    "asset" in clip && clip.asset && text.includes(clip.asset.url) ? [clip.asset] : []))[0]
  return source ? `素材「${source.name}」读取或解码失败，请检查素材后重试`
    : (detail ?? text.split("\n").filter((line) => line && !line.startsWith("RENDER_PROGRESS")).slice(0, 4).join("\n")).slice(0, 400)
}

// 心跳与进度共用一次更新；停止心跳的任务可在重启后找回。
export async function runNextEpisodeExport(render = renderEpisodeEdit) {
  const claimed = await claim()
  if (!claimed) return
  const { job, startedAt } = claimed
  const where = { id: job.id, status: "running", startedAt }
  let progress = 0
  let doc: EditDoc | undefined
  const heartbeat = setInterval(() => {
    void prisma.episodeExportJob.updateMany({ where, data: { progress } }).catch((error) => {
      console.error("[episode-export] 更新渲染进度失败", error)
    })
  }, pollMs)
  heartbeat.unref()
  try {
    doc = editDocSchema.parse(job.snapshot)
    verifySources(doc)
    const projectId = job.episode?.projectId ?? job.canvasProjectId
    if (!projectId) throw new Error("导出任务缺少所属项目")
    const result = await render(projectId, doc, (next) => { progress = next })
    await prisma.episodeExportJob.updateMany({ where, data: { status: "completed", progress: 100, storageKey: result.storageKey } })
  } catch (error) {
    await prisma.episodeExportJob.updateMany({ where, data: { status: "failed", error: describeFailure(error, doc) } })
    console.error("[episode-export] 渲染失败", job.id, error)
  } finally {
    clearInterval(heartbeat)
  }
}

// 每个 Node 进程启动一次执行器，下一项在上一项结束后才领取。
export function startEpisodeExportWorker() {
  if (globalWorker.episodeExportWorker) return
  let busy = false
  const poll = async () => {
    if (busy) return
    busy = true
    try {
      await runNextEpisodeExport()
    } catch (error) {
      console.error("[episode-export] 领取任务失败", error)
    } finally {
      busy = false
    }
  }
  globalWorker.episodeExportWorker = setInterval(() => void poll(), pollMs)
  globalWorker.episodeExportWorker.unref()
  void poll()
}
