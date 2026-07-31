// DSL 编译器:语义层(L1) → 绝对时间轴(L2)。
//
// 这里是**帧号唯一被允许出现的地方**。上游的 DSL 只说「这一段大概 4 秒」「这一段配这句话」,
// 由本模块结合真实素材信息(配音音频实测时长)解析成确定的帧区间。
//
// 为什么这一步必须存在(而不是让模型直接输出帧号):
//   一段配音到底多长,只有 TTS 返回音频之后才知道。让模型猜 `durationInFrames: 137`
//   是在让它编数字;让它写「这段念这句话」then 由本模块算,才是确定性的。
//
// 编译是**纯函数**:同样的输入永远得到同样的时间轴。所以它可缓存、可测试,
// 也让「预览看到的」和「最终渲染出来的」必然一致。
import { ASPECT_SIZE, type Transition, type VideoDoc } from "./schema"

/// 编译产物里的一段:已经落到绝对帧上。
export interface TimelineScene {
  /// 透传 DSL 的稳定 id —— 预览里点选某段、将来挂人工 override,都靠它对上号
  id: string
  kind: "cover" | "image" | "quote"
  title: string
  body: string
  imageUrl?: string
  /// 整片时间轴上的起始帧(含)
  fromFrame: number
  /// 本段帧数
  durationInFrames: number
  /// 进入本段的转场帧数(0 = 硬切)
  transitionInFrames: number
}

/// 渲染器要的全部输入。除了这个对象,渲染器不该知道 DSL 的存在。
export interface Timeline {
  width: number
  height: number
  fps: number
  style: VideoDoc["style"]
  durationInFrames: number
  scenes: TimelineScene[]
}

export interface CompileOptions {
  /// 帧率。DSL 里没有 fps —— 帧率是渲染决策,不是内容属性。
  fps?: number
  /// 配音音频的实测时长(秒),按 scene id 索引。
  /// TTS 跑完后把结果喂进来,这一段的时长就由音频说了算。没有就用 DSL 的 durationSec。
  narrationDurations?: Record<string, number>
}

/// 转场时长(秒)。语义名 → 具体数值的映射放在编译期,DSL 里只有名字。
const TRANSITION_SEC: Record<Transition, number> = {
  cut: 0,
  fade: 0.4,
}

/// 一段的最短帧数。防止 durationSec 极小或音频为 0 时算出 0 帧 —— Remotion 会拒绝 0 帧的 Sequence。
const MIN_SCENE_FRAMES = 1

/// 配音结束后留的呼吸空间(秒)。念完立刻切下一段听感很赶。
const NARRATION_TAIL_SEC = 0.35

export function compile(doc: VideoDoc, options: CompileOptions = {}): Timeline {
  const fps = options.fps ?? 30
  const { width, height } = ASPECT_SIZE[doc.aspect]
  const narrationDurations = options.narrationDurations ?? {}

  let cursor = 0
  const scenes: TimelineScene[] = doc.scenes.map((scene) => {
    // 时长优先级:配音实测时长(+ 尾部留白)> DSL 显式 durationSec。
    // 有配音时以音频为准,因为画面短于配音会把话切断——这是最刺耳的一类错误。
    const measured = narrationDurations[scene.id]
    const seconds =
      typeof measured === "number" && measured > 0 ? measured + NARRATION_TAIL_SEC : scene.durationSec

    const durationInFrames = Math.max(MIN_SCENE_FRAMES, Math.round(seconds * fps))

    // 转场吃本段开头的一部分,不额外拉长整片(否则总时长会随转场悄悄膨胀)。
    // 第一段不做转场:从黑场淡入是另一回事,不该由「段间转场」顺带决定。
    const isFirst = cursor === 0
    const transitionInFrames = isFirst
      ? 0
      : Math.min(
          durationInFrames,
          Math.round(TRANSITION_SEC[scene.transition] * fps),
        )

    const compiled: TimelineScene = {
      id: scene.id,
      kind: scene.kind,
      title: scene.title,
      body: scene.body,
      imageUrl: scene.imageUrl,
      fromFrame: cursor,
      durationInFrames,
      transitionInFrames,
    }
    cursor += durationInFrames
    return compiled
  })

  return {
    width,
    height,
    fps,
    style: doc.style,
    // 空文档也要给 1 帧:Remotion 的 Composition 不接受 0 帧,而空文档在新建时是常态。
    durationInFrames: Math.max(MIN_SCENE_FRAMES, cursor),
    scenes,
  }
}

/// 整片时长(秒)。给 UI 显示用。
export function timelineSeconds(timeline: Timeline): number {
  return timeline.durationInFrames / timeline.fps
}
