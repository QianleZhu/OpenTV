// Remotion 渲染服务(服务端入口)。
//
// 关键:本模块【不】直接 import 任何 @remotion/*——它们(经 esbuild)会被 Turbopack 拖进
// Next 模块图并在打包 esbuild 平台包时报错。改为 spawn 独立子进程 remotion/render-cli.mjs
// 去渲染(靠路径字符串启动,不被打包器追踪),本模块只做:校验入参 → 起子进程渲染到本地 mp4
// → 传 OSS(public-read)→ 返回自家 URL。@remotion/renderer 自带 ffmpeg,无需单独部署。
//
// TODO(性能):子进程每次都重新 bundle();高频使用时应缓存 serveUrl / 复用 bundle 或常驻渲染进程。
import { spawn } from "node:child_process"
import path from "node:path"
import os from "node:os"
import fs from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { promoVideoSchema, totalDurationInFrames } from "@/remotion/schema"

export interface RenderPromoOptions {
  /// 用于 OSS key 前缀(projects/{projectId}/assets/compositions/...)
  projectId: string
  /// 待校验的合成入参(PromoVideo schema)
  input: unknown
  /// 编码,默认 h264(.mp4)
  codec?: "h264" | "h265"
}

export interface RenderPromoResult {
  url: string
  durationSec: number
  storageKey: string
  width: number
  height: number
}

/// 渲染串行化:同一时间只允许一条渲染在跑。
///
/// 为什么必须串:实测一条 1080×1920 / 240 帧的渲染,并发=1 时进程树峰值就有 809MB
/// (默认并发 1418MB)。部署目标是 2c2g,基线(Next+PG+Redis+系统)已占约 500MB——
/// 两条渲染撞一起必被 OOM Killer 杀掉,而且报错只有「退出码 137」,极难查。
/// 排队最坏是等,OOM 是直接崩,宁可等。
let renderQueue: Promise<unknown> = Promise.resolve()

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = renderQueue.then(task, task)
  // 无论成败都让队列继续(不把上一条的失败传染给后面排队的)
  renderQueue = run.then(
    () => undefined,
    () => undefined,
  )
  return run
}

function runRenderCli(propsPath: string, outPath: string, codec: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const cli = path.join(process.cwd(), "remotion", "render-cli.mjs")
    const child = spawn(process.execPath, [cli, propsPath, outPath, codec], {
      cwd: process.cwd(),
    })
    // 捕获子进程输出:既透传到父进程日志,又留尾部拼进报错(否则只有"退出码 N",无从诊断)
    let buf = ""
    const cap = (d: Buffer) => {
      buf += d.toString()
      if (buf.length > 8000) buf = buf.slice(-8000)
    }
    child.stdout?.on("data", (d) => {
      cap(d)
      process.stdout.write(d)
    })
    child.stderr?.on("data", (d) => {
      cap(d)
      process.stderr.write(d)
    })
    child.on("error", reject)
    child.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`Remotion 渲染子进程退出码 ${code}\n--- 子进程输出(尾部)---\n${buf.slice(-3000)}`)),
    )
  })
}

export async function renderPromoVideo({
  projectId,
  input,
  codec = "h264",
}: RenderPromoOptions): Promise<RenderPromoResult> {
  // 0. 校验 + 补默认值(用项目 zod v4)
  const props = promoVideoSchema.parse(input)

  const tmpDir = os.tmpdir()
  const propsPath = path.join(tmpDir, `promo-props-${randomUUID()}.json`)
  const outPath = path.join(tmpDir, `promo-${randomUUID()}.mp4`)
  await fs.writeFile(propsPath, JSON.stringify(props))

  try {
    // 1. 子进程渲染到本地 mp4(@remotion/* 全在子进程,不进 Next 图)。
    //    排队:同一时间只跑一条,免得两条撞一起把小机器的内存吃穿(见 enqueue 注释)
    await enqueue(() => runRenderCli(propsPath, outPath, codec))

    // 2. 传 OSS(public-read);storage 惰性引入(aws-sdk 不进 eager 图)
    const body = await fs.readFile(outPath)
    const { uploadBuffer } = await import("@/lib/storage/upload")
    const { storageKeys } = await import("@/lib/storage/keys")
    const storageKey = storageKeys.projectAsset(
      projectId,
      `compositions/${randomUUID()}.mp4`,
    )
    const url = await uploadBuffer(storageKey, body, {
      acl: "public-read",
      contentType: "video/mp4",
    })

    const durationSec = totalDurationInFrames(props.clips) / props.fps
    return { url, storageKey, durationSec, width: props.width, height: props.height }
  } finally {
    await fs.rm(propsPath, { force: true })
    await fs.rm(outPath, { force: true })
  }
}
