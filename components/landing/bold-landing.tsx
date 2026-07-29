"use client"

// 大胆浅色构图层:巨字排版 + 多速视差(GSAP scrub)+ SVG 描边巨号(垫在 3D 后面)+
// canvas 2D 生成的分镜画 + 斜切 marquee。滚动进入每一章时,同时把 3D 摄影机
// (camera-scene 的 sceneState)tween 到新走位——文字、图层、模型三者一起动。
// 层级:描边巨号 z-0 → 3D 模型 z-10 → 内容 z-20(模型「穿」在图层之间)。

import { useEffect, useRef } from "react"
import Link from "next/link"
import { gsap } from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"
import { ArrowRight } from "lucide-react"
import { sceneState } from "./camera-scene"

/* ─────────────── canvas 2D:生成式分镜画(不是贴图库存图) ─────────────── */

function paintFrame(cv: HTMLCanvasElement, seed: number) {
  const ctx = cv.getContext("2d")
  if (!ctx) return
  const W = (cv.width = 320)
  const H = (cv.height = 180)
  const rnd = (n: number) => {
    // 决定性伪随机(seed 固定 → 每次渲染一致)
    const x = Math.sin(seed * 127.1 + n * 311.7) * 43758.5453
    return x - Math.floor(x)
  }
  // 天光渐变(每帧色相略移,像同一部片的不同镜头)
  const hue = 215 + rnd(1) * 30 - 15
  const g = ctx.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, `hsl(${hue} 34% ${88 - rnd(2) * 6}%)`)
  g.addColorStop(1, `hsl(${hue + 12} 22% ${72 - rnd(3) * 8}%)`)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  // 远山/结构剪影(两层)
  for (let layer = 0; layer < 2; layer++) {
    ctx.fillStyle = `hsl(${hue + 6} ${16 - layer * 6}% ${46 + layer * 16}% / ${0.5 - layer * 0.15})`
    ctx.beginPath()
    ctx.moveTo(0, H)
    const base = H * (0.52 + layer * 0.18)
    for (let x = 0; x <= W; x += 16) {
      ctx.lineTo(x, base + Math.sin(x * 0.02 + seed + layer * 9) * 16 - rnd(x + layer) * 10)
    }
    ctx.lineTo(W, H)
    ctx.closePath()
    ctx.fill()
  }
  // 一枚主体(日/球/包裹的抽象)
  ctx.fillStyle = `hsl(${hue - 24} 46% 78% / 0.9)`
  ctx.beginPath()
  ctx.arc(W * (0.25 + rnd(7) * 0.5), H * (0.22 + rnd(8) * 0.2), 12 + rnd(9) * 10, 0, Math.PI * 2)
  ctx.fill()
  // 暗角
  const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.75)
  v.addColorStop(0, "rgba(0,0,0,0)")
  v.addColorStop(1, "rgba(20,24,34,0.24)")
  ctx.fillStyle = v
  ctx.fillRect(0, 0, W, H)
}

function FrameThumb({ seed, label, className }: { seed: number; label?: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (ref.current) paintFrame(ref.current, seed)
  }, [seed])
  return (
    <figure className={`overflow-hidden rounded-xl border border-border bg-card shadow-md ${className ?? ""}`}>
      <canvas ref={ref} className="block aspect-video w-full" />
      {label && (
        <figcaption className="flex items-center justify-between px-2.5 py-1.5 font-mono text-[10px] text-muted-foreground">
          <span>{label}</span>
          <span className="h-1.5 w-1.5 rounded-full bg-vermilion" />
        </figcaption>
      )}
    </figure>
  )
}

/* ─────────────── SVG:描边巨号(垫在 3D 模型后面的版面锚点) ─────────────── */

function GhostNumeral({ n, className }: { n: string; className?: string }) {
  return (
    <svg viewBox="0 0 400 300" aria-hidden className={`pointer-events-none select-none ${className ?? ""}`}>
      <text
        x="50%"
        y="58%"
        dominantBaseline="middle"
        textAnchor="middle"
        fontSize="300"
        fontWeight="600"
        fill="none"
        stroke="oklch(0.205 0 0 / 0.10)"
        strokeWidth="1.6"
        fontFamily="var(--font-sans)"
      >
        {n}
      </text>
    </svg>
  )
}

/* ─────────────── 主组合 ─────────────── */

const EYEBROW = "font-mono text-xs uppercase tracking-[0.3em] text-vermilion"
const H_BIG = "font-semibold tracking-tight text-ink leading-[1.02]"

export function BoldLanding() {
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    gsap.registerPlugin(ScrollTrigger)
    const root = rootRef.current
    if (!root) return

    const ctx = gsap.context(() => {
      // 英雄逐行入场
      gsap.fromTo(
        "[data-hero-rise]",
        { opacity: 0, y: 34 },
        { opacity: 1, y: 0, duration: 1, stagger: 0.12, ease: "power3.out", delay: 0.15 },
      )

      // ── 3D 走位:每章进入视口时,把模型/相机 tween 到新机位(scrub,离开回滚)──
      const move = (trigger: string, to: Partial<Record<keyof typeof sceneState, number>>) => {
        const targets: Record<string, number> = {}
        for (const [k, v] of Object.entries(to)) targets[k] = v as number
        const proxy: Record<string, number> = {}
        for (const k of Object.keys(targets)) proxy[k] = sceneState[k as keyof typeof sceneState].target
        gsap.to(proxy, {
          ...targets,
          ease: "none",
          scrollTrigger: { trigger, start: "top 85%", end: "top 25%", scrub: 0.4 },
          onUpdate: () => {
            for (const k of Object.keys(targets)) sceneState[k as keyof typeof sceneState].target = proxy[k]
          },
        })
      }
      move("#ch-canvas", { posX: -1.9, rotY: -0.75, camZ: 6.2, camY: 1.5 })
      move("#ch-agent", { posX: 3.1, rotY: 1.9, camZ: 5.0, camY: 1.7 }) // 硬右出血特写,让出中左给对白
      move("#ch-auto", { posX: 0, rotY: 5.6, camZ: 10.5, camY: 1.9 })
      move("#ch-cta", { posX: 0, rotY: 6.9, camZ: 4.0, camY: 1.15 })

      // ── 多速视差:data-speed(1=正常;<1 慢/漂后;>1 快/冲前)──
      gsap.utils.toArray<HTMLElement>("[data-speed]").forEach((el) => {
        const sp = parseFloat(el.dataset.speed ?? "1")
        gsap.fromTo(
          el,
          { y: (1 - sp) * -220 },
          {
            y: (1 - sp) * 220,
            ease: "none",
            scrollTrigger: { trigger: el.closest("section"), start: "top bottom", end: "bottom top", scrub: true },
          },
        )
      })

      // ── marquee:随滚动横移(两条反向)──
      gsap.utils.toArray<HTMLElement>("[data-marquee]").forEach((el) => {
        const dir = el.dataset.marquee === "r" ? 1 : -1
        gsap.fromTo(
          el,
          { xPercent: dir * 6 },
          {
            xPercent: dir * -14,
            ease: "none",
            scrollTrigger: { trigger: el, start: "top bottom", end: "bottom top", scrub: true },
          },
        )
      })

      // ── SVG 胶片带路径描线 ──
      gsap.utils.toArray<SVGPathElement>("[data-draw]").forEach((p) => {
        const len = p.getTotalLength()
        gsap.fromTo(
          p,
          { strokeDasharray: len, strokeDashoffset: len },
          {
            strokeDashoffset: 0,
            ease: "none",
            scrollTrigger: { trigger: p.closest("section"), start: "top 75%", end: "center center", scrub: 0.5 },
          },
        )
      })

      // 章节文字进入
      gsap.utils.toArray<HTMLElement>("[data-reveal]").forEach((el) => {
        gsap.fromTo(
          el,
          { opacity: 0, y: 42 },
          {
            opacity: 1,
            y: 0,
            duration: 0.9,
            ease: "power3.out",
            scrollTrigger: { trigger: el, start: "top 82%" },
          },
        )
      })
    }, root)
    return () => ctx.revert()
  }, [])

  return (
    <div ref={rootRef}>
      {/* ════════ 英雄:巨字 + 模型(右)+ 斜切 marquee ════════ */}
      <section className="relative flex min-h-screen flex-col justify-center overflow-hidden px-6 pt-24 sm:px-12">
        <div className="relative z-20 mx-auto w-full max-w-7xl">
          <p data-hero-rise className={EYEBROW}>
            OpenTV — 开机
          </p>
          <h1 className={`${H_BIG} mt-6 text-[clamp(3rem,9.5vw,8.5rem)]`}>
            <span data-hero-rise className="block">
              说一个想法,
            </span>
            <span data-hero-rise className="block">
              开拍<span className="text-vermilion">一整季</span>。
            </span>
          </h1>
          <div data-hero-rise className="mt-8 flex flex-wrap items-center gap-x-10 gap-y-4">
            <div className="flex items-center gap-4">
              <Link
                href="/register"
                className="group inline-flex items-center gap-2 rounded-full bg-ink px-7 py-3.5 text-sm font-medium text-paper transition-transform hover:-translate-y-0.5"
              >
                开始创作
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
              <Link href="/login" className="border-b border-border pb-0.5 text-sm text-foreground/70 transition-colors hover:border-foreground/40 hover:text-ink">
                登录
              </Link>
            </div>
            <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
              一块画布、一个懂创作的搭档、一条自动更新的生产线——从一句话,到一部持续更新的短剧。
            </p>
          </div>
        </div>

        {/* 漂浮分镜(canvas 生成,速度各异 → 视差撕开纵深) */}
        <div data-speed="0.55" className="absolute right-[4%] top-[16%] z-0 w-40 rotate-6 opacity-90 sm:w-48">
          <FrameThumb seed={11} label="EP1 · 01 远景" />
        </div>
        <div data-speed="1.5" className="absolute bottom-[20%] right-[26%] z-20 w-36 -rotate-3 sm:w-44">
          <FrameThumb seed={23} label="EP1 · 03 特写" />
        </div>

        {/* 底部斜切 marquee(描边巨字) */}
        <div className="pointer-events-none absolute inset-x-[-10%] bottom-[4%] z-0 -rotate-3">
          <div data-marquee="l" className="whitespace-nowrap font-semibold" style={{ fontSize: "clamp(3rem,7vw,6rem)", WebkitTextStroke: "1.5px oklch(0.205 0 0 / 0.16)", color: "transparent" }}>
            想法 → 剧本 → 分镜 → 成片 → 发布 → 想法 → 剧本 → 分镜 → 成片 → 发布 →
          </div>
        </div>
        <p className="absolute bottom-8 left-1/2 z-20 -translate-x-1/2 font-mono text-[11px] tracking-[0.3em] text-muted-foreground/70">
          往下滚 · 开机
        </p>
      </section>

      {/* ════════ 01 画布:模型走位到左,分镜从右侧多速涌入 ════════ */}
      <section id="ch-canvas" className="relative overflow-hidden px-6 py-[22vh] sm:px-12">
        <GhostNumeral n="01" className="absolute -top-[6%] left-[30%] z-0 w-[42vw]" />
        <div className="relative z-20 mx-auto grid w-full max-w-7xl gap-14 lg:grid-cols-2">
          <div className="lg:col-start-2">
            <p data-reveal className={EYEBROW}>
              01 — 画布
            </p>
            <h2 data-reveal className={`${H_BIG} mt-5 text-[clamp(2.4rem,5.5vw,4.6rem)]`}>
              每一帧,
              <br />
              都过你的眼。
            </h2>
            <p data-reveal className="mt-6 max-w-md text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg">
              想法拖进画布就开始长:剧本、分镜、画面、成片,全摆在你面前;
              连着的线,就是它们的来龙去脉。不满意哪一格,点它,改到你满意。
            </p>
          </div>
        </div>
        {/* 多速分镜群(撕开三层纵深) */}
        <div data-speed="0.5" className="absolute left-[6%] top-[18%] z-0 w-44 -rotate-6 sm:w-56">
          <FrameThumb seed={31} label="EP2 · 01" />
        </div>
        <div data-speed="1.35" className="absolute bottom-[10%] left-[20%] z-20 w-40 rotate-3 sm:w-52">
          <FrameThumb seed={47} label="EP2 · 02" />
        </div>
        <div data-speed="1.7" className="absolute bottom-[4%] right-[3%] z-0 hidden w-40 -rotate-2 lg:block">
          <FrameThumb seed={53} label="EP2 · 04" />
        </div>
      </section>

      {/* ════════ 02 Agent:巨字对白(你一句 / 它一版) ════════ */}
      <section id="ch-agent" className="relative overflow-hidden px-6 py-[24vh] sm:px-12">
        <GhostNumeral n="02" className="absolute right-[28%] top-0 z-0 w-[42vw]" />
        <div className="relative z-20 mx-auto w-full max-w-7xl">
          <p data-reveal className={EYEBROW}>
            02 — 你的创作搭档
          </p>
          {/* 对白式排版:你的话实心右对齐,它的答描边左对齐 */}
          <div className="mt-10 flex flex-col gap-12">
            <p data-reveal data-speed="1.15" className={`${H_BIG} self-start text-[clamp(2rem,4.6vw,4rem)]`}>
              「开场,要更有<span className="text-vermilion">悬念</span>。」
            </p>
            <p
              data-reveal
              data-speed="0.85"
              className="ml-[5%] max-w-3xl self-start font-semibold leading-[1.18] tracking-tight text-[clamp(1.6rem,3.4vw,2.9rem)]"
              style={{ WebkitTextStroke: "1.2px oklch(0.205 0 0 / 0.55)", color: "transparent" }}
            >
              『第 1 镜换成特写:包裹上的收件人,
              <br />
              是十年前失踪的船长。』
            </p>
          </div>
          <div data-reveal className="mt-14 flex max-w-md items-center gap-4 self-start">
            <span className="h-px flex-1 bg-border" />
            <p className="text-sm text-muted-foreground">它想给你看、做给你看,拿着结果回来问你「感觉对不对」。</p>
          </div>
        </div>
      </section>

      {/* ════════ 03 自动更新:模型退远,胶片带横穿 ════════ */}
      <section id="ch-auto" className="relative overflow-hidden py-[20vh]">
        <GhostNumeral n="03" className="absolute left-[8%] top-[2%] z-0 w-[40vw]" />
        <div className="relative z-20 mx-auto w-full max-w-7xl px-6 sm:px-12">
          <p data-reveal className={EYEBROW}>
            03 — 自动更新
          </p>
          <div className="mt-5 flex flex-wrap items-end justify-between gap-6">
            <h2 data-reveal className={`${H_BIG} text-[clamp(2.4rem,5.5vw,4.6rem)]`}>
              到点,自己更新。
            </h2>
            <p data-reveal className="mb-3 rounded-full border border-border bg-card px-4 py-1.5 font-mono text-xs text-muted-foreground shadow-sm">
              每天 09:00 · 已连更 34 天
            </p>
          </div>
          <p data-reveal className="mt-5 max-w-lg text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg">
            定好节奏,它自己取材、成片、发布,像一个不休息的小团队;要你拍板的地方,它会停下来等你。
          </p>
        </div>

        {/* 胶片带:SVG 齿孔线 + canvas 帧,整条随滚动横移 */}
        <div className="relative z-20 mt-16">
          <svg className="absolute inset-x-0 top-1/2 z-0 h-40 w-full -translate-y-1/2" preserveAspectRatio="none" viewBox="0 0 1200 160" aria-hidden>
            <path data-draw d="M0,20 H1200" stroke="oklch(0.205 0 0 / 0.14)" strokeWidth="2" strokeDasharray="14 10" fill="none" />
            <path data-draw d="M0,140 H1200" stroke="oklch(0.205 0 0 / 0.14)" strokeWidth="2" strokeDasharray="14 10" fill="none" />
          </svg>
          <div data-marquee="l" className="relative z-10 flex w-max items-center gap-5 px-10">
            {[61, 67, 71, 73, 79, 83, 89].map((seed, i) => (
              <div key={seed} className="w-48 shrink-0 sm:w-56">
                <FrameThumb seed={seed} label={`EP${i + 1} · 已发布`} />
              </div>
            ))}
            <div className="w-48 shrink-0 sm:w-56">
              <div className="grid aspect-video place-items-center rounded-xl border border-dashed border-vermilion/50 bg-vermilion/5">
                <p className="font-mono text-xs text-vermilion">EP8 · 明早 09:00</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ════════ 04 连续性 + CTA:模型正面怼镜头 ════════ */}
      <section id="ch-cta" className="relative overflow-hidden px-6 pb-[16vh] pt-[22vh] sm:px-12">
        <div className="relative z-20 mx-auto w-full max-w-7xl">
          <div className="max-w-2xl">
            <p data-reveal className={EYEBROW}>
              04 — 一直讲下去
            </p>
            <h2 data-reveal className={`${H_BIG} mt-5 text-[clamp(2.4rem,5.5vw,4.6rem)]`}>
              主角不换脸,
              <br />
              一季讲到底。
            </h2>
            <p data-reveal className="mt-6 max-w-md text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg">
              人物、场景、道具都记在册,每一集都认得——这是把「一条视频」做成「一部剧」的底气。
            </p>
          </div>
        </div>
        {/* 同一主角贯穿三集(速度不同 → 漂浮) */}
        <div data-speed="1.4" className="absolute right-[8%] top-[14%] z-20 hidden w-44 rotate-3 lg:block">
          <FrameThumb seed={101} label="第 1 集 · 阿驰" />
        </div>
        <div data-speed="0.7" className="absolute bottom-[24%] right-[22%] z-0 hidden w-40 -rotate-6 lg:block">
          <FrameThumb seed={103} label="第 4 集 · 阿驰" />
        </div>
        <div data-speed="1.15" className="absolute bottom-[8%] right-[4%] z-20 hidden w-48 rotate-2 lg:block">
          <FrameThumb seed={107} label="第 9 集 · 阿驰" />
        </div>
      </section>
    </div>
  )
}
