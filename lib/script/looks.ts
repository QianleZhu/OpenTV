import type { ScriptAsset, Shot } from "./types"
import { collectAssetRefs } from "./refs"

// 每位角色独立解析，指定造型缺图时保留缺失状态，防止套用其他服装。
export function resolveLooks(shot: Shot, assets: ScriptAsset[], prompt: string) {
  const missing: string[] = []
  const selected = assets.map(asset => {
    if (asset.kind !== "character" || !prompt.includes("@" + asset.name)) return asset
    const binding = shot.characters?.find(c => c.characterId === asset.id)
    const scene = shot.sceneId ?? shot.scene
    const id = binding?.appearanceId ?? (scene ? asset.sceneAppearances?.[scene] : undefined) ?? asset.defaultAppearanceId
    if (!id) return asset
    const look = asset.appearances?.find(a => a.id === id)
    const version = look?.versions.find(v => v.id === (binding?.versionId ?? look.selectedId))
    if (!version) missing.push(asset.name + " · " + (look?.name ?? id))
    return { ...asset, imageUrl: version?.url }
  })
  return { refs: collectAssetRefs(prompt, selected), missing }
}
