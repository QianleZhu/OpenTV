// AI 能力网关接口:真执行器只依赖这份接口,不依赖任何具体供应商。
// Evolink 客户端是它的第一个实现(evolink.ts 里用 `satisfies AiGateway` 编译期锁定);
// 将来换供应商 = 写一个新对象实现这份接口,执行器与引擎零改动。

export type ChatMessage = {
  role: "system" | "user" | "assistant"
  content: string
}

/// 账户额度快照。供应商只给「已用 / 剩余」,没有月度配额——别在上层编一个分母出来。
export type AiCredits = {
  /// 这把 API key 自己的额度。unlimited=true 时 remaining 无意义(不设上限)
  token: { remaining: number; used: number; unlimited: boolean }
  /// 账户余额(整个账号的钱袋子,与用哪把 key 无关)
  user: { remaining: number; used: number }
}

export type AiGateway = {
  /// 同步文本生成
  chatComplete(params: {
    messages: ChatMessage[]
    model?: string
    temperature?: number
  }): Promise<string>

  /// 提交生图任务,返回 taskId(quality 档位随模型不同,由节点配置提供合法值)
  createImageTask(params: {
    prompt: string
    model?: string
    size?: string
    quality?: string
    /// 图生图:参考图 url(可选);连上则以这些图为参考/编辑基底生成
    imageUrls?: string[]
  }): Promise<string>

  /// 提交 TTS 任务,返回 taskId
  createSpeechTask(params: {
    prompt: string
    /// 供应商真实音色 ID(节点存规范 ID,经音色注册表解析后传入);缺省用供应商默认
    voice?: string
    speechRate?: number
    format?: string
  }): Promise<string>

  /// 提交图生视频任务,返回 taskId
  createVideoTask(params: {
    prompt: string
    imageUrls: string[]
    model?: string
    durationSec?: number
    quality?: string
    aspectRatio?: string
    /// 参考图生视频模型专属:参考视频 / 背景音乐
    videoUrls?: string[]
    audioUrls?: string[]
    /// 是否让模型生成同步音频(音效/配乐)
    generateAudio?: boolean
  }): Promise<string>

  /// 轮询任务直到完成,返回结果 URL 列表
  pollTask(taskId: string, options?: { timeoutMs?: number }): Promise<string[]>

  /// 账户额度。**两级都要**:token = 这把密钥自己的额度(可能不限),user = 账户余额。
  /// 注意供应商这里没有「本月配额」的概念,只有「已用 / 剩余」,所以上层不要凭空造月度百分比。
  getCredits(): Promise<AiCredits>
}
