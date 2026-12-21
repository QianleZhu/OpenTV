// Evolink 中转站客户端(D1):OpenAI 兼容,一个客户端覆盖文本/图像/视频/TTS。
// 两种调用模式:chat 同步返回;图像/视频/TTS 走「提交任务 → 轮询」。
// fetch 可注入,便于单测;生产用 getEvolinkClient() 从「请求级凭证」组装
// (凭证来自组织的配置表,不再读 .env——见 lib/ai/credentials.ts)。

import { currentAiCredentials, requireAiCredentials } from "./credentials"
import { ProviderTaskFailed, type AiGateway, type ChatMessage } from "./gateway"
import { AUDIO_MODELS, canonicalFromProviderId, resolveImageResolution, resolveModelId } from "./model-registry"

export type EvolinkFetch = (
  url: string,
  init?: RequestInit,
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>

export type { ChatMessage }

export type EvolinkClientConfig = {
  apiKey: string
  /// 图像/视频/任务管理的基址(默认 https://api.evolink.ai)
  baseUrl?: string
  /// 同步 Chat Completions 的基址(默认 https://api.evolink.ai)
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
  const chatBaseUrl = (config.chatBaseUrl || "https://api.evolink.ai").replace(/\/$/, "")
  const chatModel = config.chatModel || resolveModelId("chat", undefined)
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
    /// 实时读取供应商账户余额及当前 API Key 的限额。
    async getCredits() {
      const body = (await request("/v1/credits", {
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      })) as {
        success?: boolean
        message?: string
        data?: {
          user?: { remaining_credits?: number }
          token?: { remaining_credits?: number; unlimited_credits?: boolean }
        }
      } | null
      if (body?.success === false) throw new Error(body.message || "供应商查询余额失败")

      const accountRemaining = body?.data?.user?.remaining_credits
      const key = body?.data?.token
      const keyRemaining = key?.remaining_credits
      const keyUnlimited = key?.unlimited_credits
      // 把缺失的余额当成查询失败，避免给管理员显示虚假的 0。
      if (typeof accountRemaining !== "number" || typeof keyUnlimited !== "boolean" ||
          (!keyUnlimited && typeof keyRemaining !== "number")) {
        throw new Error("供应商返回的余额数据不完整")
      }
      return { accountRemaining, keyRemaining: keyUnlimited ? null : keyRemaining ?? null }
    },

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
        chatBaseUrl,
      )) as { choices?: { message?: { content?: string } }[] }

      const content = body.choices?.[0]?.message?.content
      if (typeof content !== "string" || content.length === 0) {
        throw new Error("Evolink 返回了空的文本内容")
      }
      return content
    },

    /// 提交生图任务。启用的生图模型都用 quality 指定分辨率。
    async createImageTask(params: {
      prompt: string
      model?: string
      size?: string // 比例(如 16:9)或像素 WxH
      quality?: string // 渲染质量/推理深度:low / medium / high
      resolution?: string // 输出分辨率:1K / 2K / 4K(仅 size 为比例时生效)
      imageUrls?: string[]
    }): Promise<string> {
      const model = params.model ?? resolveModelId("image", undefined)
      const canonicalId = canonicalFromProviderId("image", model)
      const quality = canonicalId
        ? resolveImageResolution(canonicalId, params.resolution ?? (canonicalId === "nano-banana-3" ? "1K" : "2K"))
        : params.quality
      const body = (await request("/v1/images/generations", {
        method: "POST",
        body: JSON.stringify({
          model,
          prompt: params.prompt,
          ...(params.size ? { size: params.size } : {}),
          ...(quality ? { quality } : {}),
          // 调试脚本可直接传未登记的上游模型，继续使用该模型原本的字段。
          ...(!canonicalId && params.resolution ? { resolution: params.resolution } : {}),
          // 图生图:传参考图 url(与参考图生视频同一约定的字段名 image_urls)
          ...(params.imageUrls && params.imageUrls.length > 0
            ? { image_urls: params.imageUrls }
            : {}),
        }),
      })) as { id?: string }

      if (!body.id) throw new Error("Evolink 未返回任务 ID")
      return body.id
    },

    // 纯音乐模式用 style 描述编曲，避免将提示词当成歌词。
    async createMusicTask(style: string, seconds: number): Promise<string> {
      const body = await request("/v1/audios/generations", {
        method: "POST",
        body: JSON.stringify({
          model: AUDIO_MODELS.music, custom_mode: true, instrumental: true,
          title: "节目配乐", style, duration: Math.min(360, Math.max(10, Math.ceil(seconds))),
        }),
      }) as { id?: string }
      if (!body.id) throw new Error("Evolink 未返回配乐任务 ID")
      return body.id
    },

    // Seed Audio 通过引号识别台词，音色描述放在台词外。
    async createSpeechTask(params: { prompt: string; voice?: string; speechRate?: number; format?: string }): Promise<string> {
      const body = await request("/v1/audios/generations", {
        method: "POST",
        body: JSON.stringify({
          model: AUDIO_MODELS.voice,
          prompt: (params.voice || "自然旁白") + "，只朗读台词，无配乐和音效。台词为：“" + params.prompt + "”",
          speech_rate: params.speechRate === undefined ? undefined : Math.round((params.speechRate - 1) * 100),
          format: params.format ?? "mp3",
        }),
      }) as { id?: string }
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
      const model = params.model ?? resolveModelId("video", undefined)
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
          ...(params.imageUrls.length ? { image_urls: params.imageUrls } : {}),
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

    // 注:这里以前有 getCredits()(GET /v1/credits,查供应商账户额度)。
    // 2026-08-10 三类调用全部接入我们自己的积分之后删掉了 —— 余额是 credit_account 里的
    // 一个整数,不必再问供应商,前端也就不用同时解释「供应商额度」和「我们的积分」两种钱。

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
          throw new ProviderTaskFailed(task.error?.message ?? "生成任务失败")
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
