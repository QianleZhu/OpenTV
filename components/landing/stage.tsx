"use client"

// 叙事段(#ov-stage):隧道飞行时的三幕文字——
//   第一幕 英雄:说一个想法,做成一整季短片。(loader 后逐字入场)
//   第二幕 创作画布:画布做精品。
//   第三幕 工作流 Agent:工作流跑量产。
// 结构 = 340vh 高的滚动轨道 + sticky 视口;三幕绝对叠放,GSAP scrub 交叉显隐。
// 构图走 Active Theory 式非对称:巨字压左下,元信息挂右上,巨型描边序号垫底。
// reduced-motion:不做 scrub,三幕退化为顺序平铺的静态三屏。

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { gsap } from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"
import { ArrowUpRight } from "lucide-react"

/// 逐字拆分(手写,CJK 友好;不依赖 SplitText)
function Chars({ text, className }: { text: string; className?: string }) {
  return (
    <span className={className} aria-label={text}>
      {text.split("").map((c, i) => (
        <span key={i} aria-hidden className="inline-block overflow-hidden align-bottom">
          <span data-char className="inline-block will-change-transform">
            {c === " " ? " " : c}
          </span>
        </span>
      ))}
    </span>
  )
}

/// 渐变字(青蓝→暖白):内联样式直通元素——CSS 管线(Tailwind v4/LightningCSS)会把
/// `background-clip: text` 剥掉(实测 computed 为 border-box),内联绕开构建层。
function GradText({ children }: { children: React.ReactNode }) {
  return (
    <span
      style={{
        backgroundImage: "linear-gradient(100deg, var(--ov-accent), oklch(0.97 0.02 250))",
        WebkitBackgroundClip: "text",
        backgroundClip: "text",
        WebkitTextFillColor: "transparent",
        color: "transparent",
      }}
    >
      {children}
    </span>
  )
}

/// 巨型描边序号(填充透明、细描边),Active Theory 式的版面锚点
function GhostNumber({ n }: { n: string }) {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute -top-10 right-2 select-none text-[38vmin] font-semibold leading-none tracking-tighter sm:right-8"
      style={{ WebkitTextStroke: "1.5px oklch(1 0 0 / 0.13)", color: "transparent" }}
    >
      {n}
    </span>
  )
}

function UnderlineLink({ href, children, accent }: { href: string; children: React.ReactNode; accent?: boolean }) {
  return (
    <Link
      href={href}
      className="group inline-flex items-center gap-1.5 border-b pb-1 text-sm tracking-wide transition-colors"
      style={{
        borderColor: accent ? "var(--ov-accent)" : "var(--ov-line-strong)",
        color: accent ? "var(--ov-accent)" : "var(--ov-text)",
      }}
    >
      {children}
      <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
    </Link>
  )
}

function ChipRow({ items, tone }: { items: string[]; tone: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
      {items.map((t, i) => (
        <span key={t} className="flex items-center gap-2">
          {i > 0 && <span style={{ color: tone }}>·</span>}
          <span className="text-sm" style={{ color: "var(--ov-muted)" }}>
            {t}
          </span>
        </span>
      ))}
    </div>
  )
}

export function Stage() {
  const stageRef = useRef<HTMLElement>(null)
  const [reduced, setReduced] = useState(false)

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // 退化为静态三屏平铺;defer 一拍避免 effect 内直接 setState(hydration 后切换)
      const t = setTimeout(() => setReduced(true), 0)
      return () => clearTimeout(t)
    }
    const stage = stageRef.current
    if (!stage) return
    gsap.registerPlugin(ScrollTrigger)
    const ctx = gsap.context(() => {
      // 英雄逐字入场(等 loader 让位)
      gsap.fromTo(
        "[data-m1] [data-char]",
        { yPercent: 115 },
        { yPercent: 0, duration: 0.9, ease: "power3.out", stagger: 0.035, delay: 1.35 },
      )
      gsap.fromTo(
        "[data-m1] [data-rise]",
        { opacity: 0, y: 22 },
        { opacity: 1, y: 0, duration: 0.9, ease: "power3.out", stagger: 0.1, delay: 1.9 },
      )

      // 三幕 scrub:m1 (hold→出) / m2 (入→hold→出) / m3 (入→hold)
      const tl = gsap.timeline({
        scrollTrigger: { trigger: stage, start: "top top", end: "bottom bottom", scrub: 0.7 },
        defaults: { ease: "none" },
      })
      tl.to("[data-m1]", { opacity: 0, y: -60, duration: 0.22 }, 0.1)
        .fromTo("[data-m2]", { opacity: 0, y: 60 }, { opacity: 1, y: 0, duration: 0.16 }, 0.3)
        .to("[data-m2]", { opacity: 0, y: -60, duration: 0.16 }, 0.56)
        .fromTo("[data-m3]", { opacity: 0, y: 60 }, { opacity: 1, y: 0, duration: 0.16 }, 0.72)
    }, stage)
    return () => ctx.revert()
  }, [])

  const momentCls = reduced
    ? "relative flex h-screen items-end px-6 pb-24 sm:px-12"
    : "absolute inset-0 flex items-end px-6 pb-24 sm:px-12"

  return (
    <section id="ov-stage" ref={stageRef} className="relative" style={{ height: reduced ? "auto" : "340vh" }}>
      <div className={reduced ? "relative" : "sticky top-0 h-screen overflow-hidden"}>
        {/* scrim ×2:底部 + 左侧(隧道深处满屏亮时,巨字仍要压得住) */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 z-0 h-[62vh]"
          style={{ background: "linear-gradient(0deg, oklch(0.07 0.01 264 / 0.92) 18%, transparent)" }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-0 z-0 w-[58vw]"
          style={{ background: "linear-gradient(90deg, oklch(0.07 0.01 264 / 0.72), transparent)" }}
        />

        {/* 第一幕 · 英雄 */}
        <div data-m1 className={momentCls}>
          {/* 右上角元信息 */}
          <div data-rise className="absolute right-6 top-24 hidden text-right sm:right-12 sm:block">
            <p className="ov-eyebrow">Canvas · Agent · Workflow</p>
            <p className="mt-2 max-w-56 text-sm leading-relaxed" style={{ color: "var(--ov-muted)" }}>
              一块画布精雕每一条,
              <br />
              一套工作流跑成一整季。
            </p>
          </div>

          <div className="relative w-full">
            <p data-rise className="ov-eyebrow mb-6">
              OpenTV — 001 / 打开画面
            </p>
            <h1 className="text-[13vmin] font-semibold leading-[0.98] tracking-tight sm:text-[11vmin]">
              <Chars text="说一个想法," className="block" />
              <span className="block">
                <Chars text="做成一整季短片。" />
              </span>
            </h1>
            <div data-rise className="mt-8 flex flex-wrap items-end justify-between gap-6">
              <p className="font-serif text-xl italic sm:text-2xl" style={{ color: "var(--ov-muted)" }}>
                Where ideas become a season.
              </p>
              <div className="flex items-center gap-8">
                <UnderlineLink href="/register" accent>
                  开始创作
                </UnderlineLink>
                <UnderlineLink href="/login">登录</UnderlineLink>
              </div>
            </div>
          </div>
        </div>

        {/* 第二幕 · 创作画布 */}
        <div data-m2 className={momentCls} style={reduced ? undefined : { opacity: 0 }}>
          <GhostNumber n="01" />
          <div className="relative w-full">
            <p className="ov-eyebrow mb-6">创作画布 — 人在环</p>
            <h2 className="text-[11vmin] font-semibold leading-[0.98] tracking-tight sm:text-[9vmin]">
              画布做<GradText>精品</GradText>。
            </h2>
            <p className="mt-6 max-w-xl text-base leading-relaxed sm:text-lg" style={{ color: "var(--ov-muted)" }}>
              无限画布 + 懂创作的侧边 Agent:脚本节点内部反复打磨(剧本 → 分镜 → 提示词),
              每一帧都过你的眼。
            </p>
            <div className="mt-7">
              <ChipRow tone="var(--ov-accent)" items={["反思回环,稳定出高质量", "图 / 视频 / 脚本统一节点", "Agent 感知并改写选中节点"]} />
            </div>
          </div>
        </div>

        {/* 第三幕 · 工作流 Agent */}
        <div data-m3 className={momentCls} style={reduced ? undefined : { opacity: 0 }}>
          <GhostNumber n="02" />
          <div className="relative w-full">
            <p className="ov-eyebrow mb-6" style={{ color: "var(--ov-warm)" }}>
              工作流 Agent — 无人值守
            </p>
            <h2 className="text-[11vmin] font-semibold leading-[0.98] tracking-tight sm:text-[9vmin]">
              工作流跑<span style={{ color: "var(--ov-warm)" }}>量产</span>。
            </h2>
            <p className="mt-6 max-w-xl text-base leading-relaxed sm:text-lg" style={{ color: "var(--ov-muted)" }}>
              每种视频类型一套 LangGraph 工作流,定时触发、自动成片;要人把关的步骤,停下等你。
            </p>
            <div className="mt-7">
              <ChipRow tone="var(--ov-warm)" items={["定时任务主动触发", "断点续跑 / 失败重试", "Remotion 逐步合成,人工可改"]} />
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
