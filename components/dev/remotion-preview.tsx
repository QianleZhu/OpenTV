"use client"

// Remotion 概念演示页(开发自用,不是产品功能)。
//
// 想让人一眼看懂三件事:
//   ① 视频里的「时间」= 一个整数帧号(拖进度条,看帧号读数跟着跳);
//   ② 视频 = 一个 React 组件 + 一份数据(改右边的控件,画面立刻变,不用重新渲染 mp4);
//   ③ 这份数据就是未来生产管线里那份「剪辑文档」(§2.5),worker 写它、Player 读它、
//      Renderer 也读它出成片——见 docs/specs/2026-07-29-production-pipeline-design.md。
import { useMemo, useState } from "react"
import dynamic from "next/dynamic"
import type { PromoVideoProps } from "@/remotion/schema"

// ssr: false 是必须的,不是优化:PromoVideo → load-fonts 在模块顶层碰 document,
// 服务端渲染阶段 import 就会抛。详见 remotion-stage.tsx 顶部注释。
const RemotionStage = dynamic(() => import("./remotion-stage"), {
  ssr: false,
  loading: () => (
    <div className="flex aspect-[9/16] max-h-[70vh] items-center justify-center rounded-xl border border-border bg-card text-sm text-muted-foreground">
      正在加载 Player…
    </div>
  ),
})

const FPS_CHOICES = [15, 24, 30, 60]

export function RemotionPreview() {
  const [fps, setFps] = useState(30)
  const [clipCount, setClipCount] = useState(2)
  const [clipFrames, setClipFrames] = useState(120)
  const [transitionFrames, setTransitionFrames] = useState(12)
  const [accentColor, setAccentColor] = useState("#1447e6")
  const [captionText, setCaptionText] = useState("改这行字,画面里的字幕立刻就变")
  const [captionFrom, setCaptionFrom] = useState(10)

  // 这就是喂给 Remotion 的全部输入。注意时长【没有】手填:
  // 总帧数由 clips 推导(Root.tsx 的 calculateMetadata 做的是同一件事)。
  const inputProps: PromoVideoProps = useMemo(
    () => ({
      width: 1080,
      height: 1920,
      fps,
      clips: Array.from({ length: clipCount }, () => ({
        durationInFrames: clipFrames,
        audioVolume: 1,
        videoVolume: 0,
      })),
      captions: [
        { text: captionText, fromFrame: captionFrom, durationInFrames: Math.max(30, clipFrames - 20) },
      ],
      productCards: [
        {
          title: "产品卡标题",
          subtitle: "副标题 / 卖点",
          fromFrame: Math.round(clipFrames * 1.2),
          durationInFrames: 80,
          position: "bottom" as const,
        },
      ],
      overlays: [
        {
          template: "lowerThird" as const,
          primary: "下三导标题",
          secondary: "LOWER THIRD",
          position: "bottom-left" as const,
          fromFrame: 12,
          durationInFrames: Math.max(40, clipFrames - 10),
        },
      ],
      transitionFrames,
      accentColor,
    }),
    [fps, clipCount, clipFrames, transitionFrames, accentColor, captionText, captionFrom],
  )

  const totalFrames = clipCount * clipFrames

  return (
    <div className="mx-auto w-full max-w-6xl px-6 py-8">
      <header className="mb-6">
        <h1 className="font-heading text-2xl font-semibold tracking-tight text-ink">
          Remotion 是什么:动手看一遍
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">
          左边这个「视频」其实是一个正在浏览器里跑的 React 组件(
          <code className="rounded bg-accent px-1 py-0.5 font-mono text-xs text-ink">
            remotion/PromoVideo.tsx
          </code>
          ),和服务端导出 mp4 用的是<strong className="text-ink">同一份组件</strong>。 右边改任何一项,
          画面立刻变——因为视频只是「组件 + 数据」的结果,不需要重新渲染文件。
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        {/* 左:Player */}
        <div>
          <RemotionStage inputProps={inputProps} />
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            片段没有 <code className="font-mono">videoSrc</code>,所以走
            <code className="font-mono">Clip.tsx</code> 里的动态占位画面(那个随帧移动的渐变本身就是
            <code className="font-mono">useCurrentFrame()</code> 算出来的)。
          </p>
        </div>

        {/* 右:控件 + 实时 props */}
        <div className="flex flex-col gap-5">
          <section className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <h2 className="mb-4 text-sm font-semibold tracking-tight text-ink">改数据</h2>
            <div className="flex flex-col gap-4">
              <Field
                label="片段数"
                hint={`${clipCount} 段 × ${clipFrames} 帧 = 共 ${totalFrames} 帧。时长不用手填,由数据推导。`}
              >
                <input
                  type="range"
                  min={1}
                  max={4}
                  value={clipCount}
                  onChange={(e) => setClipCount(Number(e.target.value))}
                  className="w-full accent-[var(--vermilion)]"
                />
              </Field>

              <Field
                label="每段帧数"
                hint={`${clipFrames} 帧 ÷ ${fps}fps = ${(clipFrames / fps).toFixed(2)} 秒/段`}
              >
                <input
                  type="range"
                  min={30}
                  max={240}
                  step={10}
                  value={clipFrames}
                  onChange={(e) => setClipFrames(Number(e.target.value))}
                  className="w-full accent-[var(--vermilion)]"
                />
              </Field>

              <Field
                label="帧率 fps"
                hint={`同样 ${totalFrames} 帧,在 ${fps}fps 下是 ${(totalFrames / fps).toFixed(2)} 秒——帧才是基本单位,秒是算出来的。`}
              >
                <div className="flex gap-1.5">
                  {FPS_CHOICES.map((f) => (
                    <button
                      key={f}
                      onClick={() => setFps(f)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                        f === fps
                          ? "border-vermilion bg-vermilion/10 text-vermilion"
                          : "border-border text-muted-foreground hover:border-foreground/20 hover:text-ink"
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </Field>

              <Field
                label="淡入帧数 transitionFrames"
                hint={
                  transitionFrames === 0
                    ? "0 = 硬切,没有淡入。"
                    : `每段开头用 ${transitionFrames} 帧(${(transitionFrames / fps).toFixed(2)} 秒)把不透明度从 0 拉到 1 —— 就是 Clip.tsx 里那句 interpolate。`
                }
              >
                <input
                  type="range"
                  min={0}
                  max={40}
                  value={transitionFrames}
                  onChange={(e) => setTransitionFrames(Number(e.target.value))}
                  className="w-full accent-[var(--vermilion)]"
                />
              </Field>

              <Field label="字幕文字" hint="纯代码渲染的字幕:不会糊、不会错字,这是不让生成模型烧字幕的原因。">
                <input
                  value={captionText}
                  onChange={(e) => setCaptionText(e.target.value)}
                  className="w-full rounded-md border border-border bg-paper px-2.5 py-1.5 text-sm text-ink outline-none focus:border-vermilion"
                />
              </Field>

              <Field label="字幕起始帧" hint={`第 ${captionFrom} 帧出现 = 第 ${(captionFrom / fps).toFixed(2)} 秒`}>
                <input
                  type="range"
                  min={0}
                  max={Math.max(10, totalFrames - 30)}
                  value={Math.min(captionFrom, Math.max(10, totalFrames - 30))}
                  onChange={(e) => setCaptionFrom(Number(e.target.value))}
                  className="w-full accent-[var(--vermilion)]"
                />
              </Field>

              <Field label="强调色 accentColor" hint="产品卡描边 / 字幕高亮。">
                <div className="flex items-center gap-2">
                  <span aria-hidden className="size-6 rounded-md border border-border" style={{ backgroundColor: accentColor }} />
                  <input aria-label="强调色" defaultValue={accentColor} maxLength={7}
                    className="w-24 rounded-lg border border-border bg-background px-2 py-1 font-mono text-sm text-ink focus:border-ink"
                    onChange={event => {
                      const value = event.target.value.trim()
                      if (/^#[0-9a-f]{6}$/i.test(value)) setAccentColor(value)
                    }}
                    onBlur={event => { event.target.value = accentColor }} />
                </div>
              </Field>
            </div>
          </section>

          <section className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <h2 className="text-sm font-semibold tracking-tight text-ink">
              喂给 Remotion 的数据(实时)
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              这份 JSON 就是全部输入。生产管线那份「剪辑文档」本质上就是它 —— worker 写它、
              Player 读它预览、Renderer 读同一份出 mp4。
            </p>
            <pre className="mt-3 max-h-72 overflow-auto rounded-lg bg-accent p-3 font-mono text-[11px] leading-relaxed text-ink">
              {JSON.stringify(inputProps, null, 2)}
            </pre>
          </section>
        </div>
      </div>
    </div>
  )
}

function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint: string
  children: React.ReactNode
}) {
  return (
    <div>
      <label className="mb-1.5 block text-xs font-medium text-ink">{label}</label>
      {children}
      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{hint}</p>
    </div>
  )
}
