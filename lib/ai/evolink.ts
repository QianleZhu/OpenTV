// Evolink 中转站客户端(D1):OpenAI 兼容,一个客户端覆盖文本/图像/视频/TTS。
// 两种调用模式:chat 同步返回;图像/视频/TTS 走「提交任务 → 轮询」。
// fetch 可注入,便于单测;生产用 getEvolinkClient() 从「请求级凭证」组装
// (凭证来自组织的配置表,不再读 .env——见 lib/ai/credentials.ts)。

import { currentAiCredentials, requireAiCredentials } from "./credentials"
import type { AiCredits, AiGateway, ChatMessage } from "./gateway"

export type EvolinkFetch = (
  url: string,
  init?: RequestInit,
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>

export type { ChatMessage }

export type EvolinkClientConfig = {
  apiKey: string
  /// 图像/视频/任务管理的基址(默认 https://api.evolink.ai)
  baseUrl?: string
  /// 文本模型的基址(官方推荐 direct 直连,默认 https://direct.evolink.ai)
  chatBaseUrl?: string
  chatModel?: string
  fetchImpl?: EvolinkFetch
  pollIntervalMs?: number
}

export type TaskState = {
  id: string
  status: "pending" | "processing" | "completed" | "failed"
  progress?: number
  results?: string[]
  error?: { message?: string }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/// 这条会原样弹给用户,所以不带供应商名字(供货渠道不是用户要关心的事)。
/// 供应商自己的 message 照旧原样带出——它很有信息量(密钥无效/欠费/内容被拒),
/// 而且里面通常不含渠道名。
function providerErrorMessage(body: unknown, status: number): string {
  const error = (body as { error?: { message?: string } } | null)?.error
  return error?.message ?? `AI 服务请求失败(HTTP ${status})`
}

export function createEvolinkClient(config: EvolinkClientConfig) {
  if (!config.apiKey) {
    throw new Error("尚未配置 AI 服务密钥,请到「设置 → AI 服务」填写你的 API Key")
  }
  // 用 || 而非 ??:.env.example 的占位是空字符串,必须一并回落默认值
  const baseUrl = (config.baseUrl || "https://api.evolink.ai").replace(/\/$/, "")
  const chatBaseUrl = (config.chatBaseUrl || "https://direct.evolink.ai").replace(/\/$/, "")
  // gpt-5.1 已下掉(被 5.6 取代),兜底跟着换 —— 留着旧 id 会在没配 chatModel 时打到不存在的模型
  const chatModel = config.chatModel || "gpt-5.6-sol"
  const fetchImpl: EvolinkFetch = config.fetchImpl ?? fetch
  const pollIntervalMs = config.pollIntervalMs ?? 3000

  async function request(
    path: string,
    init?: RequestInit,
    base: string = baseUrl,
  ): Promise<unknown> {
    const response = await fetchImpl(`${base}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        ...(init?.headers as Record<string, string> | undefined),
      },
    })
    const body = await response.json().catch(() => null)
    if (!response.ok) {
      throw new Error(providerErrorMessage(body, response.status))
    }
    return body
  }

  return {
    /// 同步文本生成(OpenAI chat completions 格式)
    async chatComplete(params: {
      messages: ChatMessage[]
      model?: string
      temperature?: number
    }): Promise<string> {
      const body = (await request(
        "/v1/chat/completions",
        {
          method: "POST",
          body: JSON.stringify({
            model: params.model ?? chatModel,
            messages: params.messages,
            ...(params.temperature !== undefined
              ? { temperature: params.temperature }
              : {}),
          }),
        },
        chatBaseUrl, // 文本模型走 direct 直连(官方推荐)
      )) as { choices?: { message?: { content?: string } }[] }

      const content = body.choices?.[0]?.message?.content
      if (typeof content !== "string" || content.length === 0) {
        throw new Error("Evolink 返回了空的文本内容")
      }
      return content
    },

    /// 提交生图任务(model 可选:gpt-image-2 / nano banana / seedream 等),返回 taskId
    async createImageTask(params: {
      prompt: string
      model?: string
      size?: string // 比例(如 16:9)或像素 WxH
      quality?: string // 渲染质量/推理深度:low / medium / high
      resolution?: string // 输出分辨率:1K / 2K / 4K(仅 size 为比例时生效)
      imageUrls?: string[]
    }): Promise<string> {
      const model = params.model ?? "gpt-image-2"
      // 画质档(1K/2K/4K)的请求字段随模型不同:Gemini(nano-banana-pro)用 quality;
      // gpt-image-2 用 resolution(其 quality 是 low/med/high,另一轴)。
      const resIsGemini = model.includes("gemini")
      const body = (await request("/v1/images/generations", {
        method: "POST",
        body: JSON.stringify({
          model,
          prompt: params.prompt,
          ...(params.size ? { size: params.size } : {}),
          ...(resIsGemini
            ? params.resolution
              ? { quality: params.resolution } // Gemini:画质档写入 quality
              : {}
            : {
                ...(params.quality ? { quality: params.quality } : {}), // gpt-image-2 渲染质量
                ...(params.resolution ? { resolution: params.resolution } : {}), // gpt-image-2 画质档
              }),
          // 图生图:传参考图 url(与参考图生视频同一约定的字段名 image_urls)
          ...(params.imageUrls && params.imageUrls.length > 0
            ? { image_urls: params.imageUrls }
            : {}),
        }),
      })) as { id?: string }

      if (!body.id) throw new Error("Evolink 未返回任务 ID")
      return body.id
    },

    /// 提交 TTS 任务(doubao-seed-audio),返回 taskId
    async createSpeechTask(params: {
      prompt: string
      /// 供应商真实音色 ID;缺省不传,用供应商默认音色
      voice?: string
      speechRate?: number
      format?: string
    }): Promise<string> {
      const body = (await request("/v1/audios/generations", {
        method: "POST",
        body: JSON.stringify({
          model: "doubao-seed-audio-1-0",
          prompt: params.prompt,
          // ⚠️ 音色走 audio_references(数组),**不是** voice。
          // 之前发的是 voice,供应商直接忽略 —— 所以选什么音色都没变化,一直是默认嗓子。
          // 文档:该数组可混放预置音色 ID 和自定义音频 URL(克隆),最多 3 项。
          ...(params.voice ? { audio_references: [params.voice] } : {}),
          ...(params.speechRate !== undefined
            ? { speech_rate: params.speechRate }
            : {}),
          format: params.format ?? "mp3",
        }),
      })) as { id?: string }

      if (!body.id) throw new Error("Evolink 未返回任务 ID")
      return body.id
    },

    /// 提交图生视频任务(Seedance 系列),返回 taskId
    async createVideoTask(params: {
      prompt: string
      imageUrls: string[]
      model?: string
      durationSec?: number
      quality?: string
      aspectRatio?: string
      /// 参考图生视频模型专属:参考视频 / 参考音频(背景音乐)
      videoUrls?: string[]
      audioUrls?: string[]
      /// 是否让模型生成同步音频(音效/配乐)
      generateAudio?: boolean
    }): Promise<string> {
      // 同端点、靠 model 区分,但**各家吃的字段不一样**,差异收敛在这儿(和 createImageTask 同一做法)。
      // MiniMax H3:quality 只认 768p / 2k(UI 给的是 480p/720p/1080p,得映射),
      //             而且它的字段表里**没有 generate_audio** —— 硬塞会被拒。
      const model = params.model ?? "seedance-2.0-image-to-video"
      const isMiniMax = model.startsWith("minimax")
      const quality = isMiniMax
        ? params.quality === "1080p" || params.quality === "2k"
          ? "2k"
          : "768p"
        : params.quality

      const body = (await request("/v1/videos/generations", {
        method: "POST",
        body: JSON.stringify({
          model,
          prompt: params.prompt,
          image_urls: params.imageUrls,
          ...(params.videoUrls && params.videoUrls.length > 0 ? { video_urls: params.videoUrls } : {}),
          ...(params.audioUrls && params.audioUrls.length > 0 ? { audio_urls: params.audioUrls } : {}),
          ...(params.durationSec !== undefined ? { duration: params.durationSec } : {}),
          ...(quality ? { quality } : {}),
          ...(params.aspectRatio ? { aspect_ratio: params.aspectRatio } : {}),
          ...(!isMiniMax && params.generateAudio !== undefined
            ? { generate_audio: params.generateAudio }
            : {}),
        }),
      })) as { id?: string }

      if (!body.id) throw new Error("Evolink 未返回任务 ID")
      return body.id
    },

    /// 账户额度(GET /v1/credits)。两级:token = 这把密钥的额度、user = 账户余额。
    /// 供应商返回的是小数(如 99416.4429),原样带出去,四舍五入交给展示层。
    async getCredits(): Promise<AiCredits> {
      const body = (await request("/v1/credits")) as {
        data?: {
          token?: { remaining_credits?: number; used_credits?: number; unlimited_credits?: boolean }
          user?: { remaining_credits?: number; used_credits?: number }
        }
        success?: boolean
        message?: string
      }
      if (body.success === false) {
        throw new Error(body.message || "查询额度失败")
      }
      const t = body.data?.token
      const u = body.data?.user
      if (!t && !u) throw new Error("额度接口返回了空数据")
      return {
        token: {
          remaining: t?.remaining_credits ?? 0,
          used: t?.used_credits ?? 0,
          unlimited: t?.unlimited_credits ?? false,
        },
        user: { remaining: u?.remaining_credits ?? 0, used: u?.used_credits ?? 0 },
      }
    },

    /// 查询任务状态
    async getTask(taskId: string): Promise<TaskState> {
      return (await request(`/v1/tasks/${taskId}`)) as TaskState
    },

    /// 轮询直到 completed(返回 results)/ failed(抛错)/ 超时(抛错)
    async pollTask(
      taskId: string,
      options: { timeoutMs?: number } = {},
    ): Promise<string[]> {
      const timeoutMs = options.timeoutMs ?? 180_000
      const startedAt = Date.now()

      for (;;) {
        const task = await this.getTask(taskId)
        if (task.status === "completed") {
          if (!task.results || task.results.length === 0) {
            throw new Error("任务完成但未返回结果")
          }
          return task.results
        }
        if (task.status === "failed") {
          throw new Error(task.error?.message ?? "生成任务失败")
        }
        if (Date.now() - startedAt >= timeoutMs) {
          throw new Error(`生成任务超时(${Math.round(timeoutMs / 1000)}s)`)
        }
        await sleep(pollIntervalMs)
      }
    },
  }
}

export type EvolinkClient = ReturnType<typeof createEvolinkClient>

/// 编译期锁定:EvolinkClient 必须实现 AiGateway 能力接口,方法签名漂移时这里会报错
type AssertImplements<T extends AiGateway> = T
export type _EvolinkImplementsGateway = AssertImplements<EvolinkClient>

/// 当前请求是否有可用凭证(执行器选择器用它决定真/桩)
export function isEvolinkConfigured(): boolean {
  return Boolean(currentAiCredentials()?.apiKey)
}

/// 按凭证缓存客户端:同一组织的连续请求复用,不同组织各自一份。
/// 键里带上基址和模型,凭证改了(用户换 key)自然命中新条目。
const clients = new Map<string, EvolinkClient>()

/// 生产入口:用「当前请求的凭证」组装(凭证由路由从组织配置表取,见 lib/ai/credentials.ts)
export function getEvolinkClient(): EvolinkClient {
  const credentials = requireAiCredentials()
  const cacheKey = [
    credentials.apiKey,
    credentials.baseUrl ?? "",
    credentials.chatBaseUrl ?? "",
    credentials.chatModel ?? "",
  ].join(" ")
  let client = clients.get(cacheKey)
  if (!client) {
    client = createEvolinkClient(credentials)
    // 一个进程里同时活跃的组织不会太多;设个上限,免得换 key 频繁时无限增长
    if (clients.size > 32) clients.clear()
    clients.set(cacheKey, client)
  }
  return client
}
