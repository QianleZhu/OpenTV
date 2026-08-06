// 视频拆解:整段视频 → Gemini(画面 + 音轨)→ 结构化的制作笔记(Markdown)。服务端专用。
//
// 为什么能直接喂视频:google 族走 Gemini 原生 /v1beta,视频经 inlineData 进模型
// (官方口径:inline 适用于 <100MB、时长 <1min 的一次性输入;默认按 1 FPS 采样,
// 且**音轨一起读**——所以「节奏 / 卡点 / BGM」这类信息拿得到,抽帧是拿不到的)。
// OpenAI 兼容口没有这个通道,所以模型必须是 videoInput=true 的那几个(见模型注册表)。
//
// 为什么先截断到 15s:一是产品约定(穿搭视频只做 15s 以内),二是顺手把请求体压小,
// 三是拆出来的节奏必须和复刻节点用的是同一个 15 秒。

import { generateText } from "ai"
import { getAgentModel } from "@/lib/ai/agent-model"
import { chatModelVideoInput, videoInputModelOptions } from "@/lib/ai/model-registry"
import { downloadToTemp } from "@/lib/media/keyframes/ffmpeg"
import { trimVideoToTemp } from "@/lib/media/trim"
import { readFile } from "node:fs/promises"
import { VIDEO_SCRIPT_SYSTEM, resolveVideoScriptPrompt } from "./prompts"

/// 请求体上限。Gemini inline 官方限 100MB,但中转站通常对请求体另有更小的限制,
/// 而 base64 还要再涨 1/3——20MB 原始数据是个保守且够用的线(15s 竖屏手机视频一般 3~8MB)。
export const MAX_VIDEO_BYTES = 20 * 1024 * 1024

/// 送进模型前统一截到多少秒(与复刻节点同一约定)
export const SCRIPT_MAX_SECONDS = 15

export type VideoScriptResult = {
  text: string
  /// 源视频超过 15s 被截断(要如实告诉用户:拆的是前 15 秒)
  trimmed: boolean
  bytes: number
}

export async function extractVideoScript(input: {
  videoUrl: string
  model?: string
  /// 用户在节点上改过的提示词;空则用 DEFAULT_VIDEO_SCRIPT_PROMPT
  prompt?: string
  maxSeconds?: number
}): Promise<VideoScriptResult> {
  const options = videoInputModelOptions()
  if (options.length === 0) {
    throw new Error("当前没有可读视频的模型可用(需要 Gemini 原生端点)")
  }
  // 模型必须能吃视频;传了不行的就回落到第一个行的,不要静默送进去等它报奇怪的错
  const model = chatModelVideoInput(input.model) ? input.model! : options[0].value

  const source = await downloadToTemp(input.videoUrl)
  let trim: Awaited<ReturnType<typeof trimVideoToTemp>> | null = null
  try {
    trim = await trimVideoToTemp(source.path, input.maxSeconds ?? SCRIPT_MAX_SECONDS)
    const bytes = await readFile(trim.path)
    if (bytes.byteLength > MAX_VIDEO_BYTES) {
      throw new Error(
        `视频体积 ${(bytes.byteLength / 1024 / 1024).toFixed(1)}MB,超过 ${MAX_VIDEO_BYTES / 1024 / 1024}MB 上限。请先压一下画质或裁短。`,
      )
    }

    // 只喂视频本体。曾经试过额外附上「抽帧宫格图 + 原声音频」,想补 Gemini 默认 1 FPS 采样的
    // 盲区——实测无效(反而慢 2.4 倍、分镜更粗),真正的瓶颈是提示词里的时间戳格式,详见 prompts.ts。
    const result = await generateText({
      model: getAgentModel(model),
      system: VIDEO_SCRIPT_SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: resolveVideoScriptPrompt(input.prompt) },
            { type: "file", data: bytes, mediaType: "video/mp4" },
          ],
        },
      ],
    })

    const text = result.text.trim()
    if (!text) throw new Error("模型没有返回内容,请重试或换一个模型")
    return { text, trimmed: trim.trimmed, bytes: bytes.byteLength }
  } finally {
    await trim?.cleanup()
    await source.cleanup()
  }
}
