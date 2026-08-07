// 供应商适配器:把「一个 AI 供应商」抽象成两个传输面。
// Evolink 只是第一个适配器;将来对接其他聚合网关、或直连官方(OpenAI/Anthropic)= 加一个
// 实现本接口的文件 + 在 registry 注册一行,节点/引擎/Agent 全不用动。
//
// 上层只认这份接口:
//   - 任务型能力走 gateway()(生图/视频/TTS/同步对话,见 AiGateway)
//   - 流式对话/工具循环走 languageModel()(Vercel AI SDK 的 LanguageModel)
// 供应商私有的差异(思考参数怎么传、推理内容在哪个字段、走哪个端点)全部收敛在适配器内部。

import type { LanguageModel, ToolSet } from "ai"
import type { ChatFamily, ProviderName } from "../model-registry"
import type { AiGateway } from "../gateway"

/// 聊天模型规范(已解析):供应商真实模型 ID + 模型族(决定用哪个原生 SDK)
export type ChatModelSpec = { providerModelId: string; family: ChatFamily }

export type ProviderAdapter = {
  /// 供应商标识(与 model-registry 的 ProviderName、providers 映射键一致)
  name: ProviderName
  /// 是否已配置(有 key 等);未配置时上层降级到演示桩
  isConfigured(): boolean
  /// 任务型能力网关(生图/视频/TTS/同步对话)
  gateway(): AiGateway
  /// 流式语言模型(Agent 对话/工具循环)。
  /// spec 已由 resolveChatModel 解析成 { 供应商真实模型 ID, 模型族 };适配器按 family
  /// 分派到对应原生 SDK。thinking 由能力层决定是否传,适配器翻译成各族的具体形态。
  languageModel(
    spec: ChatModelSpec,
    options?: {
      thinking?: "enabled" | "disabled"
      /// 本轮要不要联网。OpenAI 族据此换到 Responses 口(只有那条路能带 web_search);
      /// 其它族模型构造不变,搜索靠 webSearchTools() 给的工具
      webSearch?: boolean
    },
  ): LanguageModel
  /// 该模型族的原生联网搜索工具(供应商服务端执行)。不支持则返回空对象。
  /// 调用方把它展开进 streamText 的 tools 即可,不必判族
  webSearchTools(spec: ChatModelSpec): ToolSet
}
