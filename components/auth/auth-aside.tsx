"use client"

// OpenTV 登录/注册左侧品牌栏:落地页「帧隧道」的 CSS 回声——
// 同心 16:9 描边帧向深处收拢(纯 CSS,auth 页不开 WebGL),最内一枚发光。
// 深色影院语言(.ov token),右侧浅色表单形成刻意的明暗对撞。
import { motion } from "motion/react"
import Link from "next/link"

const FRAMES = [
  { scale: 1, rot: -4, opacity: 0.5 },
  { scale: 0.78, rot: 3, opacity: 0.6 },
  { scale: 0.6, rot: -2, opacity: 0.75 },
  { scale: 0.45, rot: 5, opacity: 0.9 },
]

const POINTS = [
  { k: "01", t: "创作画布", d: "人在环,精雕每一条" },
  { k: "02", t: "工作流 Agent", d: "无人值守,自动成片" },
  { k: "03", t: "一套素材库", d: "角色与场景一直讲下去" },
]

export function AuthAside() {
  return (
    <aside className="ov relative hidden flex-col justify-between overflow-hidden p-10 lg:flex lg:p-14">
      {/* 帧隧道回声:同心帧,缓慢呼吸;最内一枚青蓝发光 */}
      <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
        {FRAMES.map((f, i) => (
          <motion.div
            key={i}
            initial={{ opacity: 0, scale: f.scale * 1.06, rotate: f.rot }}
            animate={{ opacity: f.opacity, scale: f.scale, rotate: f.rot }}
            transition={{ delay: 0.15 + i * 0.12, duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
            className="absolute aspect-video w-[46vw] max-w-[640px] rounded-sm border"
            style={{
              borderColor: i === FRAMES.length - 1 ? "var(--ov-accent)" : "oklch(1 0 0 / 0.14)",
              boxShadow: i === FRAMES.length - 1 ? "0 0 42px oklch(0.76 0.14 216 / 0.35), inset 0 0 24px oklch(0.76 0.14 216 / 0.18)" : undefined,
            }}
          />
        ))}
        {/* 底部压暗,保证文字可读 */}
        <div className="absolute inset-0" style={{ background: "linear-gradient(15deg, var(--ov-bg) 22%, transparent 62%)" }} />
      </div>
      <div className="ov-grain" />

      {/* 品牌 */}
      <div className="relative z-10 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="relative flex h-4 w-4 items-center justify-center">
            <span className="absolute inset-0 rounded-full border" style={{ borderColor: "var(--ov-accent)" }} />
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: "var(--ov-accent)" }} />
          </span>
          <span className="text-lg font-semibold tracking-tight">OpenTV</span>
        </Link>
        <span className="ov-eyebrow">Canvas · Agent · Workflow</span>
      </div>

      {/* 主叙述 */}
      <div className="relative z-10 max-w-md">
        <motion.h2
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, delay: 0.5, ease: [0.16, 1, 0.3, 1] }}
          className="text-4xl font-semibold leading-[1.06] tracking-tight lg:text-5xl"
        >
          说一个想法,
          <br />
          做成一整季短片。
        </motion.h2>
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.9, duration: 0.8 }}
          className="mt-4 font-serif text-xl italic"
          style={{ color: "var(--ov-muted)" }}
        >
          Where ideas become a season.
        </motion.p>

        <div className="mt-10 flex flex-col gap-4">
          {POINTS.map((p, i) => (
            <motion.div
              key={p.k}
              initial={{ opacity: 0, x: -14 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 1.05 + i * 0.12, duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
              className="flex items-baseline gap-4 border-l pl-4"
              style={{ borderColor: "var(--ov-line-strong)" }}
            >
              <span className="ov-eyebrow">{p.k}</span>
              <span className="text-sm font-medium">{p.t}</span>
              <span className="text-sm" style={{ color: "var(--ov-faint)" }}>
                {p.d}
              </span>
            </motion.div>
          ))}
        </div>
      </div>

      {/* 底注 */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 1.5, duration: 0.8 }}
        className="relative z-10 flex items-center gap-2 text-xs"
        style={{ color: "var(--ov-faint)" }}
      >
        <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: "var(--ov-accent)" }} />
        连续性,是内容的一部分
      </motion.div>
    </aside>
  )
}
