"use client"

// 登录/注册左侧品牌栏:浅色,和产品同语言——一小块 dot-grid 画布上,
// 「想法 → 分镜 → 成片」的迷你节点链自己连起来(落地页画布 demo 的回声)。
import { motion } from "motion/react"
import Link from "next/link"
import { Play } from "lucide-react"

const POINTS = [
  { k: "01", t: "创作画布", d: "每一帧都过你的眼" },
  { k: "02", t: "Agent", d: "你说人话,它动手" },
  { k: "03", t: "自动更新", d: "定好节奏,自己成片" },
]

export function AuthAside() {
  return (
    <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-border bg-background p-10 lg:flex lg:p-14">
      {/* 品牌 */}
      <div className="relative z-10 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="relative flex h-4 w-4 items-center justify-center">
            <span className="absolute inset-0 rounded-full border border-vermilion" />
            <span className="h-1.5 w-1.5 rounded-full bg-vermilion" />
          </span>
          <span className="text-lg font-semibold tracking-tight text-ink">OpenTV</span>
        </Link>
        <span className="font-mono text-[10px] uppercase tracking-[0.28em] text-muted-foreground">
          画布 · Agent · 自动更新
        </span>
      </div>

      {/* 主叙述 + 迷你画布 */}
      <div className="relative z-10 max-w-md">
        <motion.h2
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.15, ease: [0.16, 1, 0.3, 1] }}
          className="text-4xl font-semibold leading-[1.08] tracking-tight text-ink"
        >
          说一个想法,
          <br />
          做成一整季短片。
        </motion.h2>

        {/* 迷你画布:想法 → 分镜 → 成片 */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.4, ease: [0.16, 1, 0.3, 1] }}
          className="dot-grid relative mt-8 h-44 overflow-hidden rounded-2xl border border-border shadow-sm"
        >
          <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
            <motion.path
              d="M 118 62 C 150 62 146 92 174 96"
              fill="none"
              stroke="var(--vermilion)"
              strokeWidth={1.5}
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ delay: 0.9, duration: 0.5, ease: "easeInOut" }}
            />
            <motion.path
              d="M 268 110 C 300 110 296 84 322 80"
              fill="none"
              stroke="var(--vermilion)"
              strokeWidth={1.5}
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ delay: 1.4, duration: 0.5, ease: "easeInOut" }}
            />
          </svg>
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.6, duration: 0.5 }}
            className="absolute left-5 top-10 w-[104px] rounded-lg border border-border bg-card p-2 shadow-sm"
          >
            <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">想法</p>
            <p className="mt-1 text-[11px] leading-snug text-ink">星际快递员的一天</p>
          </motion.div>
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 1.1, duration: 0.5 }}
            className="absolute left-[174px] top-[72px] w-[94px] rounded-lg border border-border bg-card p-1.5 shadow-sm"
          >
            <div className="grid grid-cols-2 gap-1">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="relative aspect-video overflow-hidden rounded border border-border">
                  <div className="absolute inset-0" style={{ background: `linear-gradient(${130 + i * 20}deg, oklch(0.92 0 0), oklch(0.83 0.012 252))` }} />
                </div>
              ))}
            </div>
            <p className="mt-1 text-center font-mono text-[8px] text-muted-foreground">分镜 ×4</p>
          </motion.div>
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 1.6, duration: 0.5 }}
            className="absolute left-[322px] top-[46px] w-[104px] rounded-lg border border-border bg-card p-1.5 shadow-sm"
          >
            <div className="relative aspect-video overflow-hidden rounded border border-border">
              <div className="absolute inset-0" style={{ background: "linear-gradient(135deg, oklch(0.3 0.02 260), oklch(0.2 0.02 260))" }} />
              <span className="absolute inset-0 grid place-items-center">
                <span className="grid h-5 w-5 place-items-center rounded-full bg-card/90">
                  <Play className="ml-px h-2.5 w-2.5 text-ink" />
                </span>
              </span>
            </div>
            <p className="mt-1 text-center font-mono text-[8px] text-muted-foreground">成片 00:58</p>
          </motion.div>
        </motion.div>

        <div className="mt-8 flex flex-col gap-3.5">
          {POINTS.map((p, i) => (
            <motion.div
              key={p.k}
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.7 + i * 0.12, duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
              className="flex items-baseline gap-4 border-l-2 border-border pl-4"
            >
              <span className="font-mono text-xs text-vermilion">{p.k}</span>
              <span className="text-sm font-medium text-ink">{p.t}</span>
              <span className="text-sm text-muted-foreground">{p.d}</span>
            </motion.div>
          ))}
        </div>
      </div>

      {/* 底注 */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 1.3, duration: 0.8 }}
        className="relative z-10 flex items-center gap-2 text-xs text-muted-foreground"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-vermilion" />
        连续性,是内容的一部分
      </motion.div>
    </aside>
  )
}
