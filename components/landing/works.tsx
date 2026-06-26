"use client"

import { useEffect, useRef } from "react"
import Image from "next/image"
import { motion } from "motion/react"
import { Play } from "lucide-react"
import { gsap } from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"
import { PROJECTS } from "./gallery-data"

const ALTS: Record<string, string> = {
  sanguo: "三国人物第一人称短视频成片效果，高画质古装写实画面",
  google: "科技人物纪实短视频成片，Google程序员冷静克制纪实画面",
  aigrad: "AI副业成长教程短视频，记录大学毕业生真实踩坑与翻盘的实操画面",
  song: "宋朝美食复刻短视频，还原市井烟火气与精致古风下饭美食画面",
  deepsea: "深海科普悬念纪录短视频，营造层层揭谜、冷峻幽深的探索成片画面",
  cyber: "赛博朋克科幻短视频成片，呈现风格统一、冷峻雨夜的磁悬浮通勤画面",
}

function ProjectCard({ project }: { project: typeof PROJECTS[number] }) {
  const altText = ALTS[project.id] || `${project.name}竖屏短视频成片效果展示`

  return (
    <motion.article
      whileHover={{
        y: -8,
        scale: 1.025,
      }}
      transition={{
        type: "spring",
        stiffness: 300,
        damping: 24,
      }}
      className="group relative aspect-[9/16] cursor-pointer overflow-hidden rounded-2xl border border-border bg-ink shadow-sm hover:shadow-2xl transition-shadow duration-500"
    >
      {/* 9:16 Vertical Poster Image */}
      <Image
        src={project.img || "/placeholder.svg"}
        alt={altText}
        fill
        sizes="(max-width: 768px) 100vw, (max-width: 1024px) 33vw, 30vw"
        className="object-cover opacity-90 transition-all duration-700 ease-out group-hover:scale-105 group-hover:opacity-100"
        priority={project.id === "sanguo"}
      />
      
      {/* Editorial Gradient Overlay */}
      <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/20 to-transparent opacity-95 transition-opacity duration-300 group-hover:opacity-100" />

      {/* Play Button - Hover Micro-animation */}
      <div className="absolute left-1/2 top-1/2 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-paper text-ink opacity-0 scale-75 shadow-2xl transition-all duration-300 ease-out group-hover:opacity-100 group-hover:scale-100 animate-out">
        <Play className="h-5 w-5 translate-x-0.5 fill-current text-ink" />
      </div>

      {/* Top Meta Info Badges */}
      <div className="absolute inset-x-0 top-0 flex items-center justify-between p-4 z-20">
        <span className="rounded bg-ink/75 backdrop-blur-md px-2 py-0.5 font-mono text-[10px] tracking-wider text-paper/90 border border-paper/10">
          {project.episodes} 集系列
        </span>
        <span className="rounded bg-vermilion px-2.5 py-0.5 font-mono text-[10px] font-medium tracking-wider text-paper shadow-sm">
          {project.duration} / 集
        </span>
      </div>

      {/* Bottom Content Area */}
      <div className="absolute inset-x-0 bottom-0 p-5 z-20 flex flex-col justify-end">
        {/* Genre & Style tags */}
        <div className="mb-2 flex flex-wrap gap-1.5">
          <span className="font-mono text-[9px] font-bold tracking-widest text-vermilion bg-paper/90 px-1.5 py-0.5 rounded uppercase">
            {project.genre.split(" · ")[0]}
          </span>
          {project.style.slice(0, 2).map((s, idx) => (
            <span
              key={idx}
              className="font-mono text-[9px] tracking-wider text-paper/80 border border-paper/20 bg-ink/30 px-1.5 py-0.5 rounded backdrop-blur-[2px]"
            >
              {s}
            </span>
          ))}
        </div>

        {/* Name */}
        <h3 className="font-heading text-lg font-medium text-paper leading-snug group-hover:text-vermilion transition-colors duration-300">
          {project.name}
        </h3>

        {/* Latest Episode */}
        <p className="mt-1 font-mono text-xs text-paper/70 font-light flex items-center gap-1.5">
          <span className="inline-block h-1.5 w-1.5 bg-vermilion rounded-full animate-pulse" />
          {project.latest}
        </p>

        {/* Summary (reveals elegantly on hover) */}
        <p className="mt-2 text-[11px] text-paper/60 line-clamp-2 leading-relaxed opacity-0 max-h-0 group-hover:opacity-100 group-hover:max-h-12 transition-all duration-500 ease-in-out">
          {project.summary}
        </p>
      </div>
    </motion.article>
  )
}

export function Works() {
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger)

    const ctx = gsap.context(() => {
      // 1. Title area stagger entrance
      gsap.fromTo(
        ".title-entrance",
        { opacity: 0, y: 35 },
        {
          opacity: 1,
          y: 0,
          duration: 1.2,
          ease: "power3.out",
          stagger: 0.15,
          scrollTrigger: {
            trigger: containerRef.current,
            start: "top 85%",
            toggleActions: "play none none none",
          },
        }
      )

      // 2. Cards stagger entrance
      gsap.fromTo(
        ".card-entrance",
        {
          opacity: 0,
          y: 80,
        },
        {
          opacity: 1,
          y: 0,
          duration: 1.4,
          ease: "power3.out",
          stagger: {
            amount: 0.6,
          },
          scrollTrigger: {
            trigger: containerRef.current,
            start: "top 75%",
            toggleActions: "play none none none",
          },
        }
      )

      // 3. Parallax scroll effect (desktop only)
      const mm = gsap.matchMedia()
      mm.add("(min-width: 768px)", () => {
        const elements = gsap.utils.toArray<HTMLElement>(".card-parallax")
        elements.forEach((el) => {
          const speed = parseFloat(el.getAttribute("data-speed") || "1")
          gsap.fromTo(
            el,
            { y: speed * 35 },
            {
              y: -speed * 35,
              ease: "none",
              scrollTrigger: {
                trigger: el,
                start: "top bottom",
                end: "bottom top",
                scrub: true,
              },
            }
          )
        })
      })
    }, containerRef)

    return () => ctx.revert()
  }, [])

  const columns = [
    [PROJECTS[0], PROJECTS[3]],
    [PROJECTS[1], PROJECTS[4]],
    [PROJECTS[2], PROJECTS[5]],
  ]

  const speeds = {
    sanguo: 0.5,
    google: 1.2,
    aigrad: 0.7,
    song: 1.4,
    deepsea: 0.4,
    cyber: 1.0,
  }

  return (
    <section
      id="works"
      className="relative border-t border-border bg-paper py-24 sm:py-32 overflow-hidden"
      ref={containerRef}
    >
      {/* Fine-grained visual texture for editorial print aesthetic */}
      <div className="absolute inset-0 pointer-events-none opacity-[0.02] bg-[radial-gradient(#000_1px,transparent_1px)] [background-size:16px_16px]" />

      <div className="mx-auto max-w-7xl px-5 sm:px-8 relative z-10">
        {/* Editorial Heading */}
        <div className="mb-16 md:mb-24 flex flex-col md:flex-row md:items-end md:justify-between gap-8 border-b border-border/60 pb-10">
          <div className="max-w-2xl">
            <span className="title-entrance inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.25em] text-vermilion">
              <span className="h-1.5 w-1.5 bg-vermilion rounded-full" />
              成片结果 · Output
            </span>
            <h2 className="title-entrance mt-6 font-heading text-4xl font-medium leading-tight tracking-tight text-ink sm:text-5xl lg:text-6xl text-balance">
              稳定交付高质量
              <br />
              竖屏短视频系列成片
            </h2>
          </div>
          <div className="max-w-md title-entrance">
            <p className="text-sm leading-relaxed text-foreground/70 text-pretty">
              告别单次、随机的低劣生成。我们通过专业级工作流模块与高精度视听校准，确保产出的每一集视频在调性、视觉细节和文案节奏上，皆保持始终如一的杂志级质感。
            </p>
          </div>
        </div>

        {/* Asymmetric Column Layout */}
        <div className="flex flex-col md:flex-row gap-8 md:gap-8 lg:gap-12 items-start">
          {/* Column 1: Wide Column (36%) */}
          <div className="w-full md:w-[36%] flex flex-col gap-8 md:gap-12 lg:gap-20">
            {columns[0].map((project) => {
              if (!project) return null
              const speed = speeds[project.id as keyof typeof speeds] || 1
              return (
                <div
                  key={project.id}
                  className="card-entrance flex flex-col opacity-0"
                >
                  <div className="card-parallax" data-speed={speed}>
                    <ProjectCard project={project} />
                  </div>
                </div>
              )
            })}
          </div>

          {/* Column 2: Narrow Column (28%) with Top offset */}
          <div className="w-full md:w-[28%] flex flex-col gap-8 md:gap-12 lg:gap-20 md:pt-28">
            {/* Project 1 */}
            {columns[1][0] && (
              <div className="card-entrance flex flex-col opacity-0">
                <div
                  className="card-parallax"
                  data-speed={speeds[columns[1][0].id as keyof typeof speeds] || 1}
                >
                  <ProjectCard project={columns[1][0]} />
                </div>
              </div>
            )}

            {/* Editorial Quote - adds to magazine spacing/vibe */}
            <div className="hidden md:flex flex-col justify-center py-8 text-left border-l border-border pl-6 my-4">
              <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                Design Philosophy
              </span>
              <p className="mt-2 font-heading text-sm text-ink leading-relaxed italic">
                “情绪、视觉的一致性，是低成本短片迈向高溢价作品的隐形门槛。”
              </p>
            </div>

            {/* Project 2 */}
            {columns[1][1] && (
              <div className="card-entrance flex flex-col opacity-0">
                <div
                  className="card-parallax"
                  data-speed={speeds[columns[1][1].id as keyof typeof speeds] || 1}
                >
                  <ProjectCard project={columns[1][1]} />
                </div>
              </div>
            )}
          </div>

          {/* Column 3: Wide Column (36%) with Medium offset */}
          <div className="w-full md:w-[36%] flex flex-col gap-8 md:gap-12 lg:gap-20 md:pt-14">
            {columns[2].map((project) => {
              if (!project) return null
              const speed = speeds[project.id as keyof typeof speeds] || 1
              return (
                <div
                  key={project.id}
                  className="card-entrance flex flex-col opacity-0"
                >
                  <div className="card-parallax" data-speed={speed}>
                    <ProjectCard project={project} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </section>
  )
}
