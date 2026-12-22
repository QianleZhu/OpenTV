"use client"

import { useState } from "react"
import { uid } from "@/lib/uid"
import { resolveLooks } from "@/lib/script/looks"
import type { ScriptAsset, Shot } from "@/lib/script/types"
import { uploadMedia, useCanvasStore } from "../canvas-context"
import { patchAssetData, patchShotPrompt } from "./storyboard-store"

// 角色身份图保持独立，每次上传给造型追加一个可回选的版本。
export function CharacterLooks({ asset, script }: { asset: ScriptAsset; script: string }) {
  const projectId = useCanvasStore(s => s.projectId)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const looks = asset.appearances ?? []

  // 上传成功后一次写入造型和选中版本，失败时继续使用旧图。
  async function add(file: File, lookId?: string) {
    const existing = looks.find(a => a.id === lookId)
    const name = existing?.name ?? window.prompt("造型名称，例如白色西装")?.trim()
    if (!name) return
    setBusy(true)
    setError("")
    try {
      const media = await uploadMedia(projectId, file)
      if (media.kind !== "image") throw new Error("请选择图片")
      const version = { id: uid(), url: media.url }
      const look = { id: existing?.id ?? uid(), name, versions: [...(existing?.versions ?? []), version], selectedId: version.id }
      patchAssetData(script, asset.id, { appearances: existing ? looks.map(a => a.id === existing.id ? look : a) : [...looks, look] })
    } catch (e) {
      setError(e instanceof Error ? e.message : "上传失败")
    } finally {
      setBusy(false)
    }
  }

  // 允许重复选择同一个文件追加版本。
  function upload(id?: string) {
    return <label className="cursor-pointer text-vermilion">{id ? "追加图片" : "新增造型"}
      <input hidden type="file" disabled={busy} accept="image/*" onChange={e => {
        const file = e.target.files?.[0]
        e.target.value = ""
        if (file) void add(file, id)
      }} />
    </label>
  }

  return <section className="nodrag mb-2 space-y-2 text-xs">
    <div className="flex items-center justify-between">
      <select aria-label="角色默认造型" className="bg-card" value={asset.defaultAppearanceId ?? ""}
        onChange={e => patchAssetData(script, asset.id, { defaultAppearanceId: e.target.value })}>
        <option value="">默认使用定妆图</option>
        {looks.map(a => <option key={a.id} value={a.id}>默认 · {a.name}</option>)}
      </select>
      {busy ? "上传中…" : upload()}
    </div>
    {looks.map(a => <div key={a.id} className="flex items-center gap-2">
      <span>{a.name}</span>
      {a.versions.map((v, i) => <button key={v.id} aria-label={a.name + " V" + (i + 1)}
        aria-pressed={a.selectedId === v.id} className="size-9 rounded bg-cover bg-center aria-pressed:ring-2 aria-pressed:ring-vermilion"
        style={{ backgroundImage: `url("${v.url}")` }}
        onClick={() => patchAssetData(script, asset.id, { appearances: looks.map(old =>
          old.id === a.id ? { ...old, selectedId: v.id } : old) })} />)}
      {upload(a.id)}
    </div>)}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </section>
}

// 逐人修改本镜覆盖，不改其他角色绑定或提示词里的语义名。
export function ShotLooks({ script, shot, assets, prompt }: { script: string; shot: Shot; assets: ScriptAsset[]; prompt: string }) {
  const characters = shot.characters ?? []
  const sceneAssets = assets.filter(a => a.kind === "scene" && a.name)
  const { missing, sceneId } = resolveLooks(shot, assets, prompt)
  const sceneName = sceneId ? sceneAssets.find(a => a.id === sceneId)?.name : undefined
  const autoMatched = Boolean(!shot.sceneId && sceneId && sceneName)
  const lookCharacters = assets.filter(a => a.kind === "character" && a.appearances?.length && prompt.includes("@" + a.name))
  return <div className="nodrag space-y-1 text-xs">
    {(sceneAssets.length > 0 || shot.sceneId) && lookCharacters.length > 0 && (
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground">场景</span>
        <select
          aria-label="分镜所属场景"
          className="rounded border border-border bg-card px-1.5 py-0.5 text-ink"
          value={shot.sceneId ?? ""}
          onChange={e => patchShotPrompt(script, shot.id, { sceneId: e.target.value || undefined })}
        >
          <option value="">{autoMatched ? `自动识别 · ${sceneName}` : "未指定场景"}</option>
          {sceneAssets.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>
    )}
    {lookCharacters.map(a => {
      const current = characters.find(c => c.characterId === a.id)
      const look = a.appearances!.find(l => l.id === current?.appearanceId)
      // 选择跟随时移除本镜覆盖，重新使用场景或角色默认值。
      function choose(appearanceId: string, versionId?: string) {
        const rest = characters.filter(c => c.characterId !== a.id)
        patchShotPrompt(script, shot.id, { characters: appearanceId ? [...rest, { characterId: a.id, appearanceId, versionId }] : rest })
      }
      return <div key={a.id} className="mb-2 flex flex-wrap items-center gap-2">
        <span>{a.name}</span>
        <select aria-label={a.name + "造型"} className="bg-card" value={current?.appearanceId ?? ""} onChange={e => choose(e.target.value)}>
          <option value="">跟随默认</option>
          {a.appearances!.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        {look && <select aria-label={a.name + "版本"} className="bg-card" value={current?.versionId ?? ""}
          onChange={e => choose(look.id, e.target.value || undefined)}>
          <option value="">跟随选图</option>
          {look.versions.map((v, i) => <option key={v.id} value={v.id}>固定 V{i + 1}</option>)}
        </select>}
        {sceneId && look && <button className="text-vermilion" onClick={() => patchAssetData(script, a.id,
          { sceneAppearances: { ...a.sceneAppearances, [sceneId]: look.id } })}>
          {sceneName ? `设为「${sceneName}」默认` : "设为场景默认"}
        </button>}
      </div>
    })}
    {missing.length > 0 && <p className="text-destructive">请补齐造型图 {missing.join("、")}</p>}
  </div>
}
