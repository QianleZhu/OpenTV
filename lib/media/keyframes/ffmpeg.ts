// 关键帧抽取(基础设施)—— 候选帧提取:spawn ffmpeg-static 进程外执行。
// 注意:这里的 fps 抽帧只是「取候选」,不是最终结果——真正的关键帧选择在 sampling.ts
// (感知哈希最大差异采样)。ffmpeg 二进制来自 ffmpeg-static(npm 自带,无系统依赖);
// 始终 spawn 子进程调用,不把任何重型依赖引入 Next 打包图。服务端专用。

import { spawn } from "node:child_process"
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

/// ffmpeg-static 导出的是二进制路径字符串。它用 __dirname 定位,必须配合
/// next.config 的 serverExternalPackages 保持不被打包(否则路径变成虚拟 /ROOT/)。
/// 这里再做一层存在性兜底:路径无效时按 cwd 下的 node_modules 找。
import { existsSync } from "node:fs"
import ffmpegStaticPath from "ffmpeg-static"

function resolveFfmpeg(): string | null {
  if (ffmpegStaticPath && existsSync(ffmpegStaticPath)) return ffmpegStaticPath
  const fallback = path.join(process.cwd(), "node_modules", "ffmpeg-static", "ffmpeg")
  return existsSync(fallback) ? fallback : null
}
const ffmpegPath = resolveFfmpeg()

/// 从视频文件密集抽取候选帧(JPEG)。
/// - fps:抽帧密度;maxWidth:缩到该宽度(等比),足够算指纹又省 IO
/// - durationSec:只处理开头这么多秒(可选)。抽帧宫格用它落实「超 15s 就截断」,
///   免得为一条 3 分钟的视频解码全片再把多余的帧丢掉
/// - 返回按时间升序;timestamp 取每个抽样窗口的中点(ffmpeg fps filter 语义)
export async function extractCandidateFrames(
  videoPath: string,
  opts: { fps: number; maxWidth: number; durationSec?: number },
): Promise<{ buffer: Buffer; timestampSec: number }[]> {
  if (!ffmpegPath) throw new Error("ffmpeg 二进制不可用(ffmpeg-static 未安装成功)")
  const outDir = await mkdtemp(path.join(tmpdir(), "kf-"))
  try {
    await run(ffmpegPath, [
      "-hide_banner",
      "-loglevel", "error",
      "-i", videoPath,
      // 放在 -i 之后 = 限制输出时长,ffmpeg 读到这里就停
      ...(opts.durationSec ? ["-t", String(opts.durationSec)] : []),
      // fps 抽样 + 等比缩放(-2 保证偶数高,JPEG 编码要求)
      "-vf", `fps=${opts.fps},scale=${opts.maxWidth}:-2`,
      "-qscale:v", "3", // JPEG 质量(2-5 视觉无损区间)
      path.join(outDir, "f-%04d.jpg"),
    ])
    const files = (await readdir(outDir)).filter((f) => f.endsWith(".jpg")).sort()
    return Promise.all(
      files.map(async (f, i) => ({
        buffer: await readFile(path.join(outDir, f)),
        // fps filter 输出第 i 帧对应源视频 [i/fps, (i+1)/fps) 窗口,取中点作时间戳
        timestampSec: (i + 0.5) / opts.fps,
      })),
    )
  } finally {
    await rm(outDir, { recursive: true, force: true }).catch(() => {})
  }
}

/// 把远程视频(如 OSS URL)落到临时文件,返回 { path, cleanup }。
/// 抽帧要 seek,流式喂 stdin 不可靠,统一先落盘。
export async function downloadToTemp(url: string): Promise<{ path: string; cleanup: () => Promise<void> }> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`视频下载失败(HTTP ${res.status})`)
  const dir = await mkdtemp(path.join(tmpdir(), "kfv-"))
  const filePath = path.join(dir, "video.mp4")
  await writeFile(filePath, new Uint8Array(await res.arrayBuffer()))
  return { path: filePath, cleanup: () => rm(dir, { recursive: true, force: true }).catch(() => {}) }
}

/// ffmpeg 二进制路径(不可用时抛)。给同目录之外的 ffmpeg 用法复用(如 lib/media/trim.ts),
/// 免得每个调用方各自复制一份「找二进制 + spawn + 收 stderr」。
export function ffmpegBinary(): string {
  if (!ffmpegPath) throw new Error("ffmpeg 二进制不可用(ffmpeg-static 未安装成功)")
  return ffmpegPath
}

/// 跑一次 ffmpeg(失败时把 stderr 尾部带进错误信息,便于定位)
export async function runFfmpeg(args: string[]): Promise<void> {
  await run(ffmpegBinary(), args)
}

/// 只读容器元数据取得视频时长；不解码画面，也不使用客户端填报的秒数扣费。
export async function readVideoDuration(videoPath: string): Promise<number> {
  return readStreamDuration(videoPath, "v", "参考视频")
}

// 读取生成音频的实际秒数，让字幕排期使用真实声音长度。
export async function readAudioDuration(audioPath: string): Promise<number> {
  return readStreamDuration(audioPath, "a", "配音")
}

// FFmpeg 只读取对应媒体流的容器元数据。
async function readStreamDuration(filePath: string, stream: "a" | "v", label: string): Promise<number> {
  const info = await run(ffmpegBinary(), ["-hide_banner", "-i", filePath, "-map", `0:${stream}:0`, "-t", "0", "-c", "copy", "-f", "null", "-"])
  const duration = /Duration:\s*(\d+):(\d+):([\d.]+)/.exec(info)
  if (!duration) throw new Error(`无法读取${label}时长`)
  const seconds = Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3])
  if (!(seconds > 0)) throw new Error(`${label}时长必须大于 0`)
  return seconds
}

/// 运行 FFmpeg，并保留容器元数据和出错信息。
function run(bin: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["ignore", "ignore", "pipe"] })
    let stderr = ""
    child.stderr.on("data", (d) => (stderr += String(d)))
    child.on("error", reject)
    child.on("close", (code) =>
      code === 0 ? resolve(stderr) : reject(new Error(`ffmpeg 退出码 ${code}:${stderr.slice(-400)}`)),
    )
  })
}
