import type { ScriptAsset, Shot } from "./types"
import { collectAssetRefs } from "./refs"

// 在文本中匹配最早出现、且最长优先的场景资产（避免「咖啡馆二楼」被前缀「咖啡馆」截断）。
function findSceneAsset(text: string | undefined, scenes: ScriptAsset[], requireAt: boolean): ScriptAsset | undefined {
  if (!text || !scenes.length) return undefined
  let best: { asset: ScriptAsset; pos: number } | undefined
  for (const asset of scenes) {
    const token = requireAt ? "@" + asset.name : asset.name
    const pos = text.indexOf(token)
    if (pos < 0) continue
    if (!best || pos < best.pos || (pos === best.pos && asset.name.length > best.asset.name.length)) {
      best = { asset, pos }
    }
  }
  return best?.asset
}

// 解析分镜所属的场景资产 ID：显式 sceneId 优先，其次按提示词/画面描述匹配 kind="scene" 资产；
// 绝不退回到整段 shot.scene 画面描述字符串，避免文案差一字就无法共享场景默认造型。
export function resolveShotSceneId(shot: Shot, assets: ScriptAsset[], prompt?: string): string | undefined {
  if (shot.sceneId) return shot.sceneId
  const scenes = assets.filter(a => a.kind === "scene" && a.name)
  if (!scenes.length) return undefined
  const matched =
    findSceneAsset(prompt, scenes, true) ??
    findSceneAsset(shot.imagePrompt, scenes, true) ??
    findSceneAsset(shot.videoPrompt, scenes, true) ??
    findSceneAsset(shot.scene, scenes, true) ??
    findSceneAsset(shot.scene, scenes, false)
  return matched?.id
}

// 每位角色独立解析，指定造型缺图时保留缺失状态，防止套用其他服装。
export function resolveLooks(shot: Shot, assets: ScriptAsset[], prompt: string) {
  const missing: string[] = []
  const sceneId = resolveShotSceneId(shot, assets, prompt)
  const selected = assets.map(asset => {
    if (asset.kind !== "character" || !prompt.includes("@" + asset.name)) return asset
    const binding = shot.characters?.find(c => c.characterId === asset.id)
    const id = binding?.appearanceId ?? (sceneId ? asset.sceneAppearances?.[sceneId] : undefined) ?? asset.defaultAppearanceId
    if (!id) return asset
    const look = asset.appearances?.find(a => a.id === id)
    const version = look?.versions.find(v => v.id === (binding?.versionId ?? look.selectedId))
    if (!version) missing.push(asset.name + " · " + (look?.name ?? id))
    return { ...asset, imageUrl: version?.url }
  })
  return { refs: collectAssetRefs(prompt, selected), missing, sceneId }
}
