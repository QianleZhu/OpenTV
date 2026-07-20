// 微电影提示词编译:把内容库的结构化字段确定性地拼成一条 Seedance 提示词。
// videoPrompt 不再由 Agent 手填——它是【全片共享风格 + 该分镜组的逐镜脚本 + 衔接 + 声音 + 负面】
// 的编译产物。这样每个字段都被用上(不再「写了不用」),也没有手写副本可漂移。
// 纯函数、零依赖:生产节点(compile_film_prompt)执行 + 提示词预览共用同一份逻辑。

type Character = { name?: unknown; refTag?: unknown }
type Shot = {
  timecode?: unknown
  shotSize?: unknown
  composition?: unknown
  cameraMove?: unknown
  action?: unknown
  sound?: unknown
}
type ShotGroup = {
  durationSec?: unknown
  continuity?: unknown
  shots?: unknown
}
type FilmData = {
  styleCore?: unknown
  visualBase?: unknown
  colorGrade?: unknown
  cameraRules?: unknown
  scene?: unknown
  soundPolicy?: unknown
  negativePrompt?: unknown
  characters?: unknown
  shotGroups?: unknown
}

const s = (v: unknown): string => (typeof v === "string" ? v.trim() : "")
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/// 编译第 groupIndex 个分镜组的 Seedance 提示词 + 时长(秒)。缺字段跳过,不硬塞空段。
/// 时长钳到 Seedance 约束 4-15;非法/缺省回落 5。
export function compileFilmPrompt(
  data: unknown,
  groupIndex: number,
): { prompt: string; durationSec: number } {
  const d = (data ?? {}) as FilmData
  const g = (arr(d.shotGroups)[groupIndex] ?? {}) as ShotGroup

  // 共享头:视觉基调 + 风格 + 调色 + 运镜通则 + 角色(名字=参考图)+ 场景。全片共享,保跨镜一致。
  const chars = arr(d.characters)
    .map((c) => {
      const ch = c as Character
      const name = s(ch.name)
      const tag = s(ch.refTag)
      return name ? (tag ? `${name}(参考${tag})` : name) : ""
    })
    .filter(Boolean)
  const head = [
    s(d.visualBase),
    s(d.styleCore),
    s(d.colorGrade),
    s(d.cameraRules),
    chars.length ? `角色:${chars.join("、")}` : "",
    s(d.scene) ? `场景:${s(d.scene)}` : "",
  ].filter(Boolean)

  // 时间线:逐镜(时间码 + 画面 + 景别/构图/运镜 + 同期声),一次调用内靠它切镜。
  const shotLines = arr(g.shots)
    .map((sh) => {
      const shot = sh as Shot
      const body = [
        s(shot.action),
        [s(shot.shotSize), s(shot.composition), s(shot.cameraMove)].filter(Boolean).join("/"),
        s(shot.sound) ? `同期声:${s(shot.sound)}` : "",
      ]
        .filter(Boolean)
        .join("。")
      const tc = s(shot.timecode)
      return tc ? `${tc}:${body}` : body
    })
    .filter(Boolean)

  const sections: string[] = []
  if (head.length) sections.push(`【共享头】${head.join("。")}。`)
  if (shotLines.length) sections.push(`【时间线】\n${shotLines.join("\n")}`)
  if (s(g.continuity)) sections.push(`【衔接】${s(g.continuity)}`)
  if (s(d.soundPolicy)) sections.push(`【声音】${s(d.soundPolicy)}`)
  if (s(d.negativePrompt)) sections.push(`【负面】${s(d.negativePrompt)}`)

  const raw = Number(g.durationSec)
  const durationSec = Number.isFinite(raw) && raw > 0 ? Math.min(15, Math.max(4, raw)) : 5

  return { prompt: sections.join("\n\n"), durationSec }
}
