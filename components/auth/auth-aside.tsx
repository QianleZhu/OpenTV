"use client"

// 登录/注册左栏:「信号流」——SVG 流线从左(想法)流向右(成片),蓝色虚线沿线奔跑,
// 鼠标靠近流线会被推弯避让(交互在 FlowField 内)。三枚工序 chip 钉在流上。
import { motion } from "motion/react"
import Link from "next/link"
import { Play } from "lucide-react"
import { FlowField } from "./flow-field"

const STEPS = [
  { t: "想法", d: "一句话", x: "12%", y: "27%" },
  { t: "分镜", d: "一格格过你的眼", x: "46%", y: "72%" },
  { t: "成片", d: "到点自己更新", x: "72%", y: "36%" },
]

export function AuthAside() {
  return (
    <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-border bg-background p-10 lg:flex lg:p-14">
      {/* 信号流(全幅垫底,鼠标交互) */}
      <FlowField />
      {/* 上下轻压,保证文字可读 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-40"
        style={{ background: "linear-gradient(180deg, var(--background), transparent)" }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-40"
        style={{ background: "linear-gradient(0deg, var(--background), transparent)" }}
      />

      {/* 品牌 */}
      <div className="pointer-events-none relative z-10 flex items-center justify-between">
        <Link href="/" className="pointer-events-auto flex items-center gap-2.5">
          <span className="relative flex h-4 w-4 items-center justify-center">
            <span className="absolute inset-0 rounded-full border border-vermilion" />
            <span className="h-1.5 w-1.5 rounded-full bg-vermilion" />
          </span>
          <span className="text-lg font-semibold tracking-tight text-ink">OpenTV</span>
        </Link>
        <span className="font-mono text-[10px] uppercase tracking-[0.28em] text-muted-foreground">
          想法 → 成片
        </span>
      </div>

      {/* 工序 chip:钉在流上(pointer-events 关掉,不挡流线交互) */}
      <div aria-hidden className="pointer-events-none absolute inset-0 z-10">
        {STEPS.map((s, i) => (
          <motion.div
            key={s.t}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5 + i * 0.18, duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
            className="absolute flex items-center gap-2 rounded-full border border-border bg-card/90 py-1.5 pl-2 pr-3 shadow-sm backdrop-blur-sm"
            style={{ left: s.x, top: s.y }}
          >
            {i === STEPS.length - 1 ? (
              <span className="grid h-5 w-5 place-items-center rounded-full bg-ink">
                <Play className="ml-px h-2.5 w-2.5 text-paper" />
              </span>
            ) : (
              <span className="grid h-5 w-5 place-items-center rounded-full bg-vermilion/10 font-mono text-[10px] text-vermilion">
                {i + 1}
              </span>
            )}
            <span className="text-[13px] font-medium text-ink">{s.t}</span>
            <span className="text-[11px] text-muted-foreground">{s.d}</span>
          </motion.div>
        ))}
      </div>

      {/* 主叙述 */}
      <div className="pointer-events-none relative z-10 max-w-md">
        <motion.h2
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.15, ease: [0.16, 1, 0.3, 1] }}
          className="text-4xl font-semibold leading-[1.08] tracking-tight text-ink"
        >
          说一个想法,
          <br />
          开拍一整季。
        </motion.h2>
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.4, duration: 0.8 }}
          className="mt-4 text-sm leading-relaxed text-muted-foreground"
        >
          画布上写剧本、排分镜;定好节奏,它自己开拍、成片、更新。
        </motion.p>
      </div>

      {/* 底注 */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.9, duration: 0.8 }}
        className="pointer-events-none relative z-10 flex items-center gap-2 text-xs text-muted-foreground"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-vermilion" />
        连续性,是内容的一部分 · 移动鼠标,拨一拨信号流
      </motion.div>
    </aside>
  )
}
