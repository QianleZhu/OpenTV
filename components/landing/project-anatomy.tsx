"use client"

import { useEffect, useRef } from "react"
import { motion } from "motion/react"
import { gsap } from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"
import { Lightbulb, MessagesSquare, Workflow } from "lucide-react"
import { Reveal } from "@/components/reveal"

const PILLARS = [
  {
    tag: "Inspiration",
    icon: Lightbulb,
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
  const sectionRef = useRef<HTMLElement>(null)
  const leftRef = useRef<HTMLDivElement>(null)

  // 桌面端：把左侧标题 pin 住，右侧时间轴滑过它（移动端堆叠不 pin）
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger)
    const ctx = gsap.context(() => {
      const mm = gsap.matchMedia()
      mm.add("(min-width: 1024px)", () => {
        ScrollTrigger.create({
          trigger: leftRef.current,
          start: "top 120px",
          endTrigger: sectionRef.current,
          end: "bottom bottom",
          pin: leftRef.current,
          pinSpacing: false,
        })
      })
    }, sectionRef)
    return () => ctx.revert()
  }, [])

  return (
    <section
      ref={sectionRef}
      id="how"
      className="relative border-t border-border py-24 sm:py-32"
    >
      <div className="mx-auto grid max-w-7xl gap-x-16 gap-y-12 px-5 sm:px-8 lg:grid-cols-[0.8fr_1.2fr]">
        {/* 左侧：标题区，桌面端被 GSAP pin 住 */}
        <div ref={leftRef} className="lg:self-start">
          <Reveal>
            <span className="font-mono text-xs uppercase tracking-[0.3em] text-vermilion">
              三件事,就这么简单
            </span>
          </Reveal>
          <Reveal delay={1}>
            <h2 className="mt-6 font-heading text-4xl font-medium leading-[1.1] tracking-tight text-ink text-balance sm:text-5xl">
              你只管想,
              <br />
              它帮你做
            </h2>
          </Reveal>
          <Reveal delay={2}>
            <p className="mt-6 max-w-sm leading-relaxed text-foreground/60 text-pretty">
              从一句话到一条成片,中间这条路,Inspira 替你走完——而且每一集都接得上一集。
            </p>
          </Reveal>
        </div>

        {/* 右侧：带朱砂脉络线的编辑式时间轴 */}
        <ol className="relative">
          {PILLARS.map((p, i) => (
            <Reveal key={p.title} delay={(i % 3) as 0 | 1 | 2}>
              <motion.li className="group relative grid grid-cols-[56px_1fr] gap-x-5 pb-20 last:pb-0 sm:grid-cols-[64px_1fr] sm:gap-x-7 sm:pb-28">
                {/* 轨道：节点 + 向下延伸的脉络线 */}
                <div className="relative flex justify-center">
                  {i < PILLARS.length - 1 && (
                    <span className="absolute top-14 bottom-0 w-px bg-gradient-to-b from-vermilion/55 to-vermilion/5 sm:top-16" />
                  )}
                  <motion.div
                    whileHover={{ y: -3 }}
                    transition={{ type: "spring", stiffness: 320, damping: 20 }}
                    className="relative z-10 flex size-14 items-center justify-center rounded-2xl bg-ink text-paper transition-colors duration-300 group-hover:bg-vermilion sm:size-16"
                  >
                    <p.icon className="size-5 sm:size-6" strokeWidth={1.75} />
                  </motion.div>
                </div>

                {/* 内容 */}
                <div className="pt-1.5">
                  <span className="font-mono text-[11px] uppercase tracking-[0.22em] text-muted-foreground">
                    0{i + 1} · {p.tag}
                  </span>
                  <h3 className="mt-2 font-heading text-2xl font-medium text-ink sm:text-[1.75rem]">
                    {p.title}
                  </h3>
                  <p className="mt-3 max-w-md leading-relaxed text-foreground/70 text-pretty">
                    {p.desc}
                  </p>
                </div>
              </motion.li>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  )
}
