"use client"

import { motion } from "motion/react"
import { Sparkles, MessagesSquare, Workflow } from "lucide-react"
import { Reveal } from "@/components/reveal"

const PILLARS = [
  {
    tag: "Inspiration",
    icon: Sparkles,
    title: "灵感",
    desc: "你的想法,是一切的起点。一句话,就能长成一条可以一直讲下去的内容线。",
  },
  {
    tag: "Agent",
    icon: MessagesSquare,
    title: "和你对话",
    desc: "像聊天一样,Agent 顺着你的想法发散、追问、给方案。它记得你讲过什么,越聊越懂你。",
  },
  {
    tag: "Agentic Workflow",
    icon: Workflow,
    title: "自动执行",
    desc: "灵感定了,工作流自动开干:写文案、出画面、配音、剪辑、成片。每一步都能点开看——而且节点本身也能是 Agent,会自己思考、发散。",
  },
]

export function ProjectAnatomy() {
  return (
    <section id="how" className="relative border-t border-border py-24 sm:py-32">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <Reveal>
            <span className="text-xs uppercase tracking-[0.3em] text-vermilion">
              三件事,就这么简单
            </span>
          </Reveal>
          <Reveal delay={1}>
            <h2 className="mt-6 font-heading text-4xl font-medium leading-tight tracking-tight text-ink text-balance sm:text-5xl">
              你只管想,它帮你做
            </h2>
          </Reveal>
        </div>

        <div className="mt-14 grid gap-4 md:grid-cols-3">
          {PILLARS.map((p, i) => (
            <Reveal key={p.title} delay={(i % 3) as 0 | 1 | 2}>
              <motion.div
                whileHover={{ y: -6 }}
                transition={{ type: "spring", stiffness: 300, damping: 22 }}
                className="group relative h-full overflow-hidden rounded-3xl border border-border bg-card/60 p-7 transition-colors hover:border-vermilion/50"
              >
                <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
                  0{i + 1} · {p.tag}
                </span>
                <div className="mt-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-ink text-paper transition-colors group-hover:bg-vermilion">
                  <p.icon className="h-5 w-5" />
                </div>
                <h3 className="mt-5 font-heading text-2xl font-medium text-ink">
                  {p.title}
                </h3>
                <p className="mt-3 text-sm leading-relaxed text-foreground/70 text-pretty">
                  {p.desc}
                </p>

                {/* connector arrow between pillars */}
                {i < PILLARS.length - 1 && (
                  <span className="pointer-events-none absolute -right-3 top-1/2 hidden -translate-y-1/2 text-2xl text-vermilion/40 md:block">
                    →
                  </span>
                )}
              </motion.div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}
