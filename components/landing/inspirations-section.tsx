"use client"

import dynamic from "next/dynamic"
import { Reveal } from "@/components/reveal"

const InspirationGallery = dynamic(
  () => import("./inspiration-gallery").then((m) => m.InspirationGallery),
  { ssr: false },
)

export function InspirationsSection() {
  return (
    <section id="inspirations" className="relative border-t border-border py-24 sm:py-32">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <Reveal>
            <span className="text-xs uppercase tracking-[0.3em] text-vermilion">
              Inspiration · 拖拽翻看
            </span>
          </Reveal>
          <Reveal delay={1}>
            <h2 className="mt-6 font-heading text-4xl font-medium leading-tight tracking-tight text-ink text-balance sm:text-5xl">
              任何题材,都能讲成一条好内容
            </h2>
          </Reveal>
          <Reveal delay={2}>
            <p className="mt-5 leading-relaxed text-foreground/70 text-pretty">
              拖动、点击、或用箭头切换。三国、Google 工程师、毕业生玩转 AI、深海未解之谜…… 题材你随便定,Agent
              都能帮你想下去,而且越往后越像同一个人在讲。
            </p>
          </Reveal>
        </div>

        <Reveal delay={1}>
          <div className="mt-12">
            <InspirationGallery />
          </div>
        </Reveal>
      </div>
    </section>
  )
}
