// 视频截断:只保留开头 N 秒。服务端专用(spawn ffmpeg,不进 Next 打包图)。
//
// 为什么这是个共用模块:「穿搭视频只做 15s 以内,超了就截断」是产品级约定,
// 视频拆解(送进 Gemini 前)和后面的复刻节点(生成前)都要走同一条截断,
// 两边算出的 15 秒必须是同一个 15 秒,否则拆出来的节奏和复刻出来的画面对不上。
//
// -c copy = 不重编码:秒级完成、零画质损失。代价是切点只能落在关键帧上,
// 所以实际时长可能比 seconds 略长一点(通常不到 1 秒)——对我们的用途无所谓,
// 需要精确切点的场合再换重编码。

import { mkdtemp, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { runFfmpeg } from "./keyframes/ffmpeg"

export type TrimResult = {
  /// 截断后的文件路径(未截断时 = 原路径)
  path: string
  /// 是否真的截掉了内容
  trimmed: boolean
  cleanup: () => Promise<void>
}

/// 把视频截到开头 seconds 秒。已经短于 seconds 就原样返回(不白跑一次 ffmpeg)。
export async function trimVideoToTemp(
  srcPath: string,
  seconds: number,
  durationSec?: number,
): Promise<TrimResult> {
  const noop = { path: srcPath, trimmed: false, cleanup: async () => {} }
  if (!(seconds > 0)) return noop
  // 已知时长且本来就没超 → 不动
  if (durationSec !== undefined && durationSec <= seconds) return noop

  const dir = await mkdtemp(path.join(tmpdir(), "trim-"))
  const out = path.join(dir, "trimmed.mp4")
  const cleanup = () => rm(dir, { recursive: true, force: true }).catch(() => {})
  try {
    await runFfmpeg([
      "-hide_banner", "-loglevel", "error", "-y",
      "-i", srcPath,
      "-t", String(seconds),
      "-c", "copy",
      // 让 moov 前置:边下边读的场景更友好,对我们是顺手的好处
      "-movflags", "+faststart",
      out,
    ])
    const [srcInfo, outInfo] = await Promise.all([stat(srcPath), stat(out)])
    // 输出和输入一样大 = 根本没截到东西(源比 seconds 还短)
    return { path: out, trimmed: outInfo.size < srcInfo.size, cleanup }
  } catch (e) {
    await cleanup()
    throw e
  }
}
