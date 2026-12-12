// AI 能力网关接口:真执行器只依赖这份接口,不依赖任何具体供应商。
// Evolink 客户端是它的第一个实现(evolink.ts 里用 `satisfies AiGateway` 编译期锁定);
// 将来换供应商 = 写一个新对象实现这份接口,执行器与引擎零改动。

export type ChatMessage = {
  role: "system" | "user" | "assistant"
  content: string
}

/// 任务状态快照(供应商中立;Evolink 的 TaskState 与之结构兼容)
export type AiTaskState = {
  id: string
  status: "pending" | "processing" | "completed" | "failed"
  progress?: number
  results?: string[]
  error?: { message?: string }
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
    resolution?: string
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

  /// 查一次任务状态(不阻塞)。给「任务 ID 已持久化,刷新后对账回显」用:
  /// 提交请求死了(热重载/断连)也能拿 ID 问到真实状态,完成收结果、失败清标记。
  getTask(taskId: string): Promise<AiTaskState>

  // 注:以前这里还有 getCredits()(查供应商账户额度)。2026-08-10 三类调用全部接入
  // 我们自己的积分之后删掉了 —— 余额是 credit_account 里的一个整数,不必再问供应商,
  // 前端也就不用同时解释两种钱。
}
