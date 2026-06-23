"use client"

import Image from "next/image"
import { motion } from "motion/react"
import { Play } from "lucide-react"
import { Reveal } from "@/components/reveal"
import { PROJECTS } from "./gallery-data"

export function Works() {
  return (
    <section id="works" className="relative border-t border-border bg-card/40 py-24 sm:py-32">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-xl">
            <Reveal>
              <span className="text-xs uppercase tracking-[0.3em] text-vermilion">
                成片结果 · Output
              </span>
            </Reveal>
            <Reveal delay={1}>
              <h2 className="mt-6 font-heading text-4xl font-medium leading-tight tracking-tight text-ink text-balance sm:text-5xl">
                不管什么题材,
                <br className="hidden sm:block" />
                都稳定产出可发布的视频
              </h2>
            </Reveal>
          </div>
          <Reveal delay={2}>
            <p className="max-w-xs text-sm leading-relaxed text-foreground/70 text-pretty">
              竖屏、配音、字幕、运镜一次到位。同一条线下的视频风格统一、前后呼应——观众追的,是「下一集」。
            </p>
          </Reveal>
        </div>

        {/* results grid */}
        <div className="mt-14 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {PROJECTS.map((p, i) => (
            <Reveal key={p.id} delay={i % 3}>
              <motion.article
                whileHover={{ y: -8 }}
                transition={{ type: "spring", stiffness: 300, damping: 24 }}
                className="group relative aspect-[9/16] cursor-pointer overflow-hidden rounded-2xl border border-border bg-ink"
              >
                <Image
                  src={p.img || "/placeholder.svg"}
                  alt={`${p.name} — ${p.latest}`}
                  fill
                  sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 16vw"
                  className="object-cover opacity-90 transition-all duration-500 group-hover:scale-105 group-hover:opacity-100"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-ink/85 via-ink/10 to-transparent" />

                {/* play */}
                <div className="absolute left-1/2 top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-paper/85 text-ink opacity-0 shadow-lg transition-all duration-300 group-hover:opacity-100">
                  <Play className="h-4 w-4 translate-x-0.5 fill-current" />
                </div>

                {/* meta */}
                <div className="absolute inset-x-0 top-0 flex items-center justify-between p-3">
                  <span className="rounded-full bg-ink/55 px-2 py-0.5 text-[10px] font-medium text-paper backdrop-blur">
                    {p.episodes} 集
                  </span>
                  <span className="rounded-full bg-ink/55 px-2 py-0.5 text-[10px] text-paper backdrop-blur">
                    {p.duration}
                  </span>
                </div>
                <div className="absolute inset-x-0 bottom-0 p-3">
                  <p className="line-clamp-1 font-heading text-sm font-medium text-paper">
                    {p.name}
                  </p>
                  <p className="mt-0.5 line-clamp-1 text-[11px] text-paper/70">
                    {p.latest}
                  </p>
                </div>
              </motion.article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}
