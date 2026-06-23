"use client"

import { motion } from "motion/react"
import Link from "next/link"

const TOPICS = [
  { id: "P1", title: "三国 · 第一人称", genre: "历史" },
  { id: "P2", title: "Google 工程师的一生", genre: "纪实" },
  { id: "P3", title: "大学毕业生玩转 AI", genre: "教程" },
  { id: "P4", title: "深海未解之谜", genre: "科普" },
]

export function AuthAside() {
  return (
    <aside className="relative hidden flex-col justify-between overflow-hidden bg-ink p-10 text-paper lg:flex lg:p-14">
      {/* grain / texture */}
      <div className="pointer-events-none absolute inset-0 opacity-[0.04] [background-image:radial-gradient(circle_at_1px_1px,var(--color-paper)_1px,transparent_0)] [background-size:22px_22px]" />

      {/* top brand */}
      <div className="relative z-10 flex items-baseline gap-3">
        <Link href="/" className="font-serif text-2xl tracking-tight">
          Inspira
        </Link>
        <span className="text-xs tracking-[0.3em] text-paper/50">灵感即资产</span>
      </div>

      {/* center narrative */}
      <div className="relative z-10 max-w-md">
        <motion.p
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          className="font-serif text-3xl leading-snug text-balance lg:text-[2.6rem] lg:leading-[1.15]"
        >
          说个想法,
          <br />
          剩下的
          <br />
          交给它。
        </motion.p>

        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.4, duration: 0.8 }}
          className="mt-6 text-sm leading-relaxed text-paper/60"
        >
          和 Agent 聊出灵感,工作流自动做成片。题材你随便定,它都能帮你一直讲下去。
        </motion.p>

        {/* animated topic list */}
        <div className="mt-10">
          <div className="mb-3 text-xs tracking-[0.3em] text-paper/40">随便一个题材,都能讲</div>
          <div className="relative flex flex-col gap-px">
            {/* connecting line */}
            <motion.div
              initial={{ scaleY: 0 }}
              animate={{ scaleY: 1 }}
              transition={{ delay: 0.6, duration: 0.9, ease: "easeInOut" }}
              style={{ originY: 0 }}
              className="absolute left-[5px] top-2 bottom-2 w-px bg-gradient-to-b from-vermilion via-vermilion/60 to-transparent"
            />
            {TOPICS.map((node, i) => (
              <motion.div
                key={node.id}
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.7 + i * 0.12, duration: 0.5 }}
                className="group relative flex items-center gap-4 py-2.5 pl-6"
              >
                <motion.span
                  className="absolute left-0 top-1/2 h-[11px] w-[11px] -translate-y-1/2 rounded-full border border-vermilion bg-ink"
                  animate={node.id === "P1" ? { boxShadow: ["0 0 0 0 rgba(214,69,46,0.5)", "0 0 0 8px rgba(214,69,46,0)"] } : {}}
                  transition={{ repeat: Number.POSITIVE_INFINITY, duration: 2.2 }}
                />
                <span className="text-sm text-paper/85">{node.title}</span>
                <span className="ml-auto font-mono text-[11px] uppercase tracking-wider text-vermilion">{node.genre}</span>
              </motion.div>
            ))}
          </div>
        </div>
      </div>

      {/* footer principle */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 1.2, duration: 0.8 }}
        className="relative z-10 flex items-center gap-2 text-xs text-paper/40"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-vermilion" />
        连续性,是内容的一部分
      </motion.div>
    </aside>
  )
}
