// 供应商适配器注册表(服务端):按 activeProvider() 选出当前适配器。
// 新增供应商 = 写一个 ProviderAdapter,在这里登记一行,并在 model-registry 加名字/映射。
// 引擎与 Agent 只经这里取传输面,不认任何具体供应商。

import { activeProvider, type ProviderName } from "../model-registry"
import type { ProviderAdapter } from "./types"
import { evolinkAdapter } from "./evolink"

const ADAPTERS: Record<ProviderName, ProviderAdapter> = {
  evolink: evolinkAdapter,
}

/// 当前供应商的适配器(名字由 activeProvider 决定)
export function getActiveProvider(): ProviderAdapter {
  return ADAPTERS[activeProvider()]
}

/// 已配置(有 key)则返回当前适配器,否则 null——上层据此在真跑与演示桩间选择
export function getConfiguredProvider(): ProviderAdapter | null {
  const adapter = getActiveProvider()
  return adapter.isConfigured() ? adapter : null
}
