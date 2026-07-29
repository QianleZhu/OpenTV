"use client"

// 怎么做:三根能力支柱(无限画布 / 侧边 Agent / LangGraph+Remotion 引擎)。
// 承接「两种形态」,讲清楚创作当下的手感与底层引擎。

import { motion } from "motion/react"
import { LayoutGrid, MessagesSquare, Cpu } from "lucide-react"

const PILLARS = [
  {
    icon: LayoutGrid,
    title: "无限画布",
    body: "把想法拖进画布,节点即所见——图 / 视频 / 脚本 / 文本统一成一种节点,节点间的连线是数据血缘,不用你搭图。",
  },
  {
    icon: MessagesSquare,
    title: "侧边 Agent",
    body: "点中哪个节点,Agent 就懂哪个:帮你改提示词、优化、生成,还能用「/」引用你自己的技巧库。",
  },
  {
    icon: Cpu,
    title: "LangGraph + Remotion 引擎",
    body: "脚本节点内 LangGraph 反思打磨;工作流用 Remotion 逐步把片子合成出来——精品和量产共用一套底座。",
  },
]

const reveal = {
  hidden: { opacity: 0, y: 28 },
  show: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.75, delay: i * 0.1, ease: [0.16, 1, 0.3, 1] as const },
  }),
}

export function HowItWorks() {
  return (
    <section
      id="build"
      className="relative border-t py-28 sm:py-36"
      style={{ borderColor: "var(--ov-line)", background: "var(--ov-bg)" }}
    >
      <div className="mx-auto max-w-7xl px-6 sm:px-10">
        <motion.div
          variants={reveal}
          custom={0}
          initial="hidden"
          whileInView="show"
          viewport={{ once: true, margin: "-100px" }}
          className="max-w-3xl"
        >
          <p className="ov-eyebrow">怎么做</p>
          <h2 className="mt-5 text-balance text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
            创作者不必是提示词工程师。
          </h2>
          <p className="mt-5 max-w-xl text-pretty text-base leading-relaxed" style={{ color: "var(--ov-muted)" }}>
            你只管说想法、看画面、挑更好的那条;搭图、编排、合成这些脏活,交给引擎。
          </p>
        </motion.div>

        <div className="mt-16 grid gap-px overflow-hidden rounded-3xl border sm:grid-cols-3" style={{ borderColor: "var(--ov-line)", background: "var(--ov-line)" }}>
          {PILLARS.map((p, i) => (
            <motion.div
              key={p.title}
              variants={reveal}
              custom={i + 1}
              initial="hidden"
              whileInView="show"
              viewport={{ once: true, margin: "-80px" }}
              className="p-8 sm:p-10"
              style={{ background: "var(--ov-bg)" }}
            >
              <span
                className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border"
                style={{ borderColor: "var(--ov-line-strong)", color: "var(--ov-accent)" }}
              >
                <p.icon className="h-5 w-5" />
              </span>
              <h3 className="mt-6 text-lg font-semibold tracking-tight">{p.title}</h3>
              <p className="mt-3 text-sm leading-relaxed" style={{ color: "var(--ov-muted)" }}>
                {p.body}
              </p>
              <span className="mt-6 block text-5xl font-semibold tabular-nums" style={{ color: "var(--ov-line-strong)" }}>
                0{i + 1}
              </span>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  )
}
