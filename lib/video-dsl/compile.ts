// DSL 编译器:语义层(L1) → 绝对时间轴(L2)。
//
// 这里是**帧号唯一被允许出现的地方**。上游的 DSL 只说「这一幕念这几句话」,
// 由本模块结合真实素材信息(每句配音的实测时长)解析成确定的帧区间。
//
// 为什么这一步必须存在(而不是让模型直接输出帧号):
//   一句旁白念多久,只有 TTS 返回音频之后才知道。让模型猜 `fromFrame: 137`
//   是在让它编数字;让它写「这句念什么」then 由本模块算,才是确定性的。
//
// 编译是**纯函数**:同样的输入永远得到同样的时间轴。所以它可缓存、可测试,
// 也让「预览看到的」和「最终渲染出来的」必然一致。
import { ASPECT_SIZE, type ShowSettings, type Transition, type VideoDoc } from "./schema"

/// 一条排好期的字幕。
export interface TimelineLine {
  id: string
  text: string
  audioUrl?: string
  /// 相对**整片**的起始帧
  fromFrame: number
  durationInFrames: number
}

/// 编译产物里的一幕:已经落到绝对帧上。
export interface TimelineScene {
  /// 透传 DSL 的稳定 id —— 预览里点选某幕、将来挂人工 override,都靠它对号
  id: string
  kind: "hook" | "story"
  headline: string
  imageUrl?: string
  fromFrame: number
  durationInFrames: number
  /// 进入本幕的转场帧数(0 = 硬切)
  transitionInFrames: number
  /// 本幕的字幕(帧号是**整片**绝对帧,渲染时不用再换算)
  lines: TimelineLine[]
}

/// 渲染器要的全部输入。除了这个对象,渲染器不该知道 DSL 的存在。
export interface Timeline {
  width: number
  height: number
  fps: number
  style: ShowSettings["style"]
  durationInFrames: number
  scenes: TimelineScene[]
}

export interface CompileOptions {
  /// 帧率。DSL 里没有 fps —— 帧率是渲染决策,不是内容属性。
  fps?: number
}

/// 编译需要的节目设定切片。画幅决定分辨率、风格包决定渲染 token ——
/// 它们是**节目级**的,不在单集文档里,所以必须由调用方传进来。
export type CompileSettings = Pick<ShowSettings, "aspect" | "style">

/// 转场时长(秒)。语义名 → 具体数值的映射放在编译期,DSL 里只有名字。
const TRANSITION_SEC: Record<Transition, number> = {
  cut: 0,
  fade: 0.4,
}

/// Remotion 不接受 0 帧的 Sequence,任何时长都至少给 1 帧。
const MIN_FRAMES = 1

/// 没有配音时按字数估算每句时长。
/// 每秒 6 字:抖音解说节奏。实测 5 字/秒 + 0.28s 句间隔「太拖沓」(2026-08-04 用户反馈)。
const CHARS_PER_SEC = 6
/// 每句之间的呼吸停顿(秒)。0.28 拖沓、0 又太赶,0.12 是收紧后的折中。
const LINE_GAP_SEC = 0.12
/// 句子再短也要够看清
const MIN_LINE_SEC = 0.9

/// 估算一句话的时长(秒)。只在没有 TTS 实测值时用。
export function estimateLineSeconds(text: string): number {
  const chars = text.trim().length
  return Math.max(MIN_LINE_SEC, chars / CHARS_PER_SEC)
}

export function compile(
  doc: VideoDoc,
  settings: CompileSettings,
  options: CompileOptions = {},
): Timeline {
  const fps = options.fps ?? 30
  const { width, height } = ASPECT_SIZE[settings.aspect]

  let cursor = 0
  const scenes: TimelineScene[] = doc.scenes.map((scene) => {
    const sceneStart = cursor

    // 先把本幕的字幕逐条排开,幕长 = 各句之和。
    // 时长优先级:TTS 实测 > 按字数估算。画面绝不能短于配音,否则话会被切断。
    const lines: TimelineLine[] = []
    let inner = 0
    for (const line of scene.lines) {
      const seconds =
        typeof line.durationSec === "number" && line.durationSec > 0
          ? line.durationSec
          : estimateLineSeconds(line.text)
      const durationInFrames = Math.max(MIN_FRAMES, Math.round((seconds + LINE_GAP_SEC) * fps))
      lines.push({
        id: line.id,
        text: line.text,
        audioUrl: line.audioUrl,
        fromFrame: sceneStart + inner,
        // 句间停顿只占画面时间，字幕随人声结束。
        durationInFrames: line.audioUrl && line.durationSec ? Math.ceil(seconds * fps) : durationInFrames,
      })
      inner += durationInFrames
    }

    // 没有字幕的幕(hook / 纯画面)用 durationSec 兜底
    const durationInFrames =
      lines.length > 0 ? inner : Math.max(MIN_FRAMES, Math.round(scene.durationSec * fps))

    // 转场吃本幕开头的一部分,不额外拉长整片(否则总时长会随转场悄悄膨胀)。
    // 第一幕不做转场:从黑场淡入是另一回事,不该由「幕间转场」顺带决定。
    const transitionInFrames =
      sceneStart === 0
        ? 0
        : Math.min(durationInFrames, Math.round(TRANSITION_SEC[scene.transition] * fps))

    cursor += durationInFrames

    return {
      id: scene.id,
      kind: scene.kind,
      headline: scene.headline,
      imageUrl: scene.imageUrl,
      fromFrame: sceneStart,
      durationInFrames,
      transitionInFrames,
      lines,
    }
  })

  return {
    width,
    height,
    fps,
    style: settings.style,
    // 空文档也要给 1 帧:Composition 不接受 0 帧,而空文档在新建时是常态。
    durationInFrames: Math.max(MIN_FRAMES, cursor),
    scenes,
  }
}

/// 整片时长(秒)。给 UI 显示用。
export function timelineSeconds(timeline: Timeline): number {
  return timeline.durationInFrames / timeline.fps
}

/// 整片字幕条数。给 UI 显示用。
export function timelineLineCount(timeline: Timeline): number {
  return timeline.scenes.reduce((n, s) => n + s.lines.length, 0)
}
