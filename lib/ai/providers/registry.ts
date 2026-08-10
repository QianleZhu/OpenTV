// 供应商适配器注册表(服务端):按 activeProvider() 选出当前适配器。
// 新增供应商 = 写一个 ProviderAdapter,在这里登记一行,并在 model-registry 加名字/映射。
// 引擎与 Agent 只经这里取传输面,不认任何具体供应商。

import { activeProvider, type ProviderName } from "../model-registry"
import type { ProviderAdapter } from "./types"
import { evolinkAdapter } from "./evolink"
import { withBilling } from "@/lib/credits/billed-gateway"
import { withTextBilling } from "@/lib/credits/billed-model"

const ADAPTERS: Record<ProviderName, ProviderAdapter> = {
  evolink: evolinkAdapter,
}

// 计费装饰器在这里统一套上 —— **两个传输面都要套**:
//   gateway()       生图/生视频:参数已定,先扣后调,失败退回
//   languageModel() 文本对话:token 数只有调用后才知道,所以是后置结算
// 所有拿模型的路径都经过这两个函数,新加的调用点自动就是计费的,
// 不会出现「新功能忘了扣费」。不在计费上下文里(脚本、集成测试)或用户用自己的密钥时,
// 装饰器直接放行。
const billed = (adapter: ProviderAdapter): ProviderAdapter => ({
  ...adapter,
  gateway: () => withBilling(adapter.gateway()),
  languageModel: (spec, options) =>
    withTextBilling(adapter.languageModel(spec, options), spec.providerModelId),
})

/// 当前供应商的适配器(名字由 activeProvider 决定)
export function getActiveProvider(): ProviderAdapter {
  return billed(ADAPTERS[activeProvider()])
}

/// 已配置(有 key)则返回当前适配器,否则 null——上层据此在真跑与演示桩间选择
export function getConfiguredProvider(): ProviderAdapter | null {
  const adapter = getActiveProvider()
  return adapter.isConfigured() ? adapter : null
}
