"use client"

// 大胆浅色构图层:巨字排版 + 多速视差(GSAP scrub)+ SVG 描边巨号(垫在 3D 后面)+
// canvas 2D 生成的分镜画 + 斜切 marquee。滚动进入每一章时,同时把 3D 摄影机
// (camera-scene 的 sceneState)tween 到新走位——文字、图层、模型三者一起动。
// 层级:描边巨号 z-0 → 3D 模型 z-10 → 内容 z-20(模型「穿」在图层之间)。

import { useEffect, useRef } from "react"
import Image from "next/image"
import Link from "next/link"
import { gsap } from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"
import { ArrowRight } from "lucide-react"
import { sceneState } from "./studio-scene"

/* ─────────────── 剧照:public/frames 下的真实 AI 剧照(占位素材,后续可整套替换) ─────────────── */

function Still({ src, label, className, eager }: { src: string; label?: string; className?: string; eager?: boolean }) {
  return (
    <figure className={`overflow-hidden rounded-xl border border-border bg-card shadow-md ${className ?? ""}`}>
      <Image
        src={`/frames/${src}.jpg`}
        alt={label ?? "剧照"}
        width={800}
        height={446}
        unoptimized // 文件已离线压缩(800w/~70KB);绕过优化器,避免其缓存吐旧图
        loading={eager ? "eager" : "lazy"}
        className="block aspect-video w-full object-cover"
      />
      {label && (
        <figcaption className="flex items-center justify-between px-2.5 py-1.5 font-mono text-[10px] text-muted-foreground">
          <span>{label}</span>
          <span className="h-1.5 w-1.5 rounded-full bg-vermilion" />
        </figcaption>
      )}
    </figure>
  )
}

/* ─────────────── OpenTV 巨字水印:描边字标,随滚动视差 ─────────────── */

function GhostWord({ className, speed }: { className?: string; speed: string }) {
  return (
    <div
      data-speed={speed}
      aria-hidden
      className={`pointer-events-none select-none whitespace-nowrap font-semibold tracking-tight ${className ?? ""}`}
      style={{ WebkitTextStroke: "1.5px oklch(0.205 0 0 / 0.09)", color: "transparent" }}
    >
      OpenTV
    </div>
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

      // ── 3D 主线:全页一条进度(0→1)喂给片场——机器人写剧本→走→排分镜→走→开拍→走→剪辑
      ScrollTrigger.create({
        trigger: root,
        start: "top top",
        end: "bottom bottom",
        scrub: true,
        onUpdate: (self) => {
          sceneState.progress.target = self.progress
        },
      })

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

      // ── marquee:随滚动横移(r = 下滑向左走;l = 向右)──
      gsap.utils.toArray<HTMLElement>("[data-marquee]").forEach((el) => {
        const dir = el.dataset.marquee === "r" ? 1 : -1
        gsap.fromTo(
          el,
          { xPercent: dir * 8 },
          {
            xPercent: dir * -22,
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

        {/* OpenTV 巨字水印:垫在 3D 后面,自己一档视差速度 */}
        <GhostWord speed="0.7" className="absolute -top-[3%] right-[-5%] z-0 text-[19vw] leading-none" />

        {/* 漂浮剧照(真实 AI 剧照,速度各异 → 视差撕开纵深) */}
        <div data-speed="0.55" className="absolute right-[4%] top-[16%] z-0 w-40 rotate-6 opacity-90 sm:w-48">
          <Still src="float-a" label="EP1 · 01 远景" eager />
        </div>
        <div data-speed="1.5" className="absolute bottom-[16%] right-[44%] z-20 w-36 -rotate-3 sm:w-44">
          <Still src="float-b" label="EP1 · 03 特写" eager />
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
              01 — 写剧本
            </p>
            <h2 data-reveal className={`${H_BIG} mt-5 text-[clamp(2.4rem,5.5vw,4.6rem)]`}>
              一句话,
              <br />
              长成一集剧本。
            </h2>
            <p data-reveal className="mt-6 max-w-md text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg">
              想法丢进画布,它就坐下来写:人物、世界观、这一集的钩子——
              写完摆在你面前,改哪句,点哪句。
            </p>
          </div>
        </div>
        {/* 多速剧照群(撕开三层纵深) */}
        <div data-speed="0.5" className="absolute left-[6%] top-[18%] z-0 w-44 -rotate-6 sm:w-56">
          <Still src="sc1" label="EP2 · 01" />
        </div>
        <div data-speed="1.35" className="absolute bottom-[10%] left-[20%] z-20 w-40 rotate-3 sm:w-52">
          <Still src="sc2" label="EP2 · 02" />
        </div>
        <div data-speed="1.7" className="absolute bottom-[4%] right-[3%] z-0 hidden w-40 -rotate-2 lg:block">
          <Still src="sc3" label="EP2 · 04" />
        </div>
      </section>

      {/* ════════ 02 Agent:巨字对白(你一句 / 它一版) ════════ */}
      <section id="ch-agent" className="relative overflow-hidden px-6 py-[24vh] sm:px-12">
        <GhostNumeral n="02" className="absolute right-[28%] top-0 z-0 w-[42vw]" />
        <div className="relative z-20 mx-auto w-full max-w-7xl">
          <p data-reveal className={EYEBROW}>
            02 — 排分镜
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
        <GhostWord speed="0.85" className="absolute right-[-4%] top-[36%] z-0 text-[17vw] leading-none" />
        <div className="relative z-20 mx-auto w-full max-w-7xl px-6 sm:px-12">
          <p data-reveal className={EYEBROW}>
            03 — 开拍 · 自动更新
          </p>
          <div className="mt-5 flex flex-wrap items-end justify-between gap-6">
            <h2 data-reveal className={`${H_BIG} text-[clamp(2.4rem,5.5vw,4.6rem)]`}>
              到点,自己开拍。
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
          {/* 下滑 → 带子向左走,把后面的 EP 送进视野 */}
          <div data-marquee="r" className="relative z-10 flex w-max items-center gap-5 px-10">
            {["ep1", "ep2", "ep3", "ep4", "ep5", "ep6", "ep7"].map((src, i) => (
              <div key={src} className="w-48 shrink-0 sm:w-56">
                <Still src={src} label={`EP${i + 1} · 已发布`} />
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
              04 — 剪辑 · 播出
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
        {/* OpenTV 巨字压轴(电视登场的那一章,品牌和「播出」同框) */}
        <GhostWord speed="1.12" className="absolute bottom-[-4%] left-[-3%] z-0 text-[21vw] leading-none" />

        {/* 同一主角贯穿三集(速度不同 → 漂浮;避开中右侧的 3D 剪辑台) */}
        <div data-speed="1.35" className="absolute right-[3%] top-[10%] z-20 hidden w-44 rotate-3 lg:block">
          <Still src="char1" label="第 1 集 · 阿驰" />
        </div>
        <div data-speed="0.75" className="absolute right-[2%] top-[46%] z-0 hidden w-40 -rotate-3 lg:block">
          <Still src="char4" label="第 4 集 · 阿驰" />
        </div>
        <div data-speed="1.15" className="absolute bottom-[5%] right-[40%] z-20 hidden w-48 rotate-2 lg:block">
          <Still src="char9" label="第 9 集 · 阿驰" />
        </div>
      </section>
    </div>
  )
}
