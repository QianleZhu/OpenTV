"use client"

import { useEffect, useRef } from "react"
import Image from "next/image"
import Link from "next/link"
import {
  motion,
  useMotionValue,
  useSpring,
  useTransform,
  type MotionValue,
} from "motion/react"
import { gsap } from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"

const ease = [0.22, 1, 0.36, 1] as const

const floats = [
  { src: "/results/liubei.png", alt: "三国·第一人称「刘备」成片画面", className: "right-0 top-4 w-44 sm:w-56", depth: 26, rotate: 5, delay: 0.3 },
  { src: "/project-covers/ai-grad.png", alt: "毕业生玩转 AI 成片画面", className: "left-2 bottom-8 w-36 sm:w-44", depth: 16, rotate: -7, delay: 0.45 },
  { src: "/project-covers/cyber-commute.png", alt: "赛博通勤成片画面", className: "right-24 bottom-0 w-40 sm:w-48", depth: 40, rotate: 8, delay: 0.6 },
]
type Float = (typeof floats)[number]

export function Hero() {
  const mx = useMotionValue(0)
  const my = useMotionValue(0)
  const sx = useSpring(mx, { stiffness: 120, damping: 20 })
  const sy = useSpring(my, { stiffness: 120, damping: 20 })

  return (
    <section
      className="relative flex min-h-[100dvh] items-center overflow-hidden pt-28"
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        mx.set((e.clientX - r.left) / r.width - 0.5)
        my.set((e.clientY - r.top) / r.height - 0.5)
      }}
    >
      <div className="paper-grain pointer-events-none absolute inset-0 z-0" />

      <div className="relative z-10 mx-auto grid w-full max-w-7xl items-center gap-12 px-5 sm:px-8 lg:grid-cols-[1.05fr_0.95fr]">
        {/* copy */}
        <div className="max-w-2xl">
          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, ease }}
            className="mb-6 inline-flex items-center gap-2 rounded-full border border-border bg-card/70 px-4 py-1.5 text-xs uppercase tracking-[0.22em] text-muted-foreground backdrop-blur"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-vermilion" />
            Inspiration · Agent · Agentic Workflow
          </motion.p>

          <motion.h1
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.9, ease, delay: 0.06 }}
            className="font-heading text-5xl font-medium leading-[1.05] tracking-tight text-ink text-balance sm:text-6xl lg:text-7xl"
          >
            说个想法,
            <br />
            剩下的交给
            <span className="italic text-vermilion">它</span>。
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.9, ease, delay: 0.18 }}
            className="mt-6 max-w-md text-lg leading-relaxed text-foreground/70 text-pretty"
          >
            和 Agent 聊出灵感,工作流自动做成片。一句话,变成一条条能直接发布的短视频。
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.9, ease, delay: 0.3 }}
            className="mt-9 flex flex-wrap items-center gap-4"
          >
            <Link
              href="/register"
              className="rounded-full bg-ink px-7 py-3.5 text-sm font-medium text-paper shadow-sm transition-transform hover:-translate-y-0.5"
            >
              免费开始
            </Link>
            <a
              href="#how"
              className="group inline-flex items-center gap-2 rounded-full border border-border bg-card/60 px-7 py-3.5 text-sm text-ink backdrop-blur transition-colors hover:border-vermilion"
            >
              看怎么用
              <span className="transition-transform group-hover:translate-x-1">→</span>
            </a>
          </motion.div>
        </div>

        {/* floating result cards */}
        <div className="relative hidden h-[460px] lg:block">
          {floats.map((f, i) => (
            <FloatCard key={f.src} f={f} i={i} sx={sx} sy={sy} />
          ))}
        </div>
      </div>

      {/* scroll hint */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 1.1, duration: 1 }}
        className="absolute bottom-8 left-1/2 z-10 -translate-x-1/2 text-center"
      >
        <div className="mx-auto h-10 w-px overflow-hidden bg-border">
          <motion.div
            className="h-4 w-px bg-vermilion"
            animate={{ y: [0, 24, 0] }}
            transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
          />
        </div>
      </motion.div>
    </section>
  )
}

/** 单张漂浮成片卡。抽成组件后，视差用的 useTransform 在顶层调用，不再违反 Hooks 规则。 */
function FloatCard({
  f,
  i,
  sx,
  sy,
}: {
  f: Float
  i: number
  sx: MotionValue<number>
  sy: MotionValue<number>
}) {
  const x = useTransform(sx, (v) => v * f.depth)
  const y = useTransform(sy, (v) => v * f.depth)
  const wrapRef = useRef<HTMLDivElement>(null)

  // 外层：按景深做滚动视差（越"深"的卡移动越多）。与内层鼠标视差分离，互不冲突。
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger)
    const ctx = gsap.context(() => {
      gsap.to(wrapRef.current, {
        yPercent: -(10 + f.depth * 0.5),
        ease: "none",
        scrollTrigger: {
          trigger: wrapRef.current,
          start: "top bottom",
          end: "bottom top",
          scrub: 1,
        },
      })
    })
    return () => ctx.revert()
  }, [f.depth])

  return (
    <div ref={wrapRef} className={`absolute ${f.className}`}>
      <motion.div
        initial={{ opacity: 0, y: 40, rotate: f.rotate * 1.6 }}
        animate={{ opacity: 1, y: 0, rotate: f.rotate }}
        transition={{ duration: 1, ease, delay: f.delay }}
        style={{ x, y }}
      >
        <motion.div
          animate={{ y: [0, -12, 0] }}
          transition={{ duration: 5 + i, repeat: Infinity, ease: "easeInOut" }}
          className="overflow-hidden rounded-2xl border border-border/60 bg-card shadow-[0_24px_60px_-24px_rgba(0,0,0,0.45)]"
          style={{ rotate: `${f.rotate}deg` }}
        >
          <Image
            src={f.src || "/placeholder.svg"}
            alt={f.alt}
            width={420}
            height={746}
            className="h-auto w-full object-cover"
            priority={i === 0}
          />
        </motion.div>
      </motion.div>
    </div>
  )
}
