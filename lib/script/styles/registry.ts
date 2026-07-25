// 风格包注册表。显式选择:styleId → 风格包。加一个风格 = import + 数组加一行。

import type { StylePack } from "./types"
import { cinematicPack } from "./cinematic"

export const STYLE_PACKS: StylePack[] = [cinematicPack]
export const DEFAULT_STYLE = "cinematic"

export function getStylePack(id?: string): StylePack {
  return STYLE_PACKS.find((p) => p.id === id) ?? STYLE_PACKS[0]
}

/// UI 下拉选项(目前只有 cinematic;加包即自动多出)
export function styleOptions() {
  return STYLE_PACKS.map((p) => ({ value: p.id, label: p.label }))
}
