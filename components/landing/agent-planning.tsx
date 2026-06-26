"use client"

import { useEffect, useRef, useState } from "react"
import { motion, AnimatePresence } from "motion/react"
import { gsap } from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"
import { Sparkles, Brain, Send, ArrowRight, Link2, RotateCcw } from "lucide-react"
import { USER_PROMPT, THINKING_STEPS, INSPIRATIONS } from "./demo-data"

export function AgentPlanning() {
  const sectionRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const userBubbleRef = useRef<HTMLDivElement>(null)
  const thinkingCardRef = useRef<HTMLDivElement>(null)
  const tlRef = useRef<gsap.core.Timeline | null>(null)

  const [visibleSteps, setVisibleSteps] = useState<number>(0)
  const [isThinking, setIsThinking] = useState<boolean>(true)
  const [isDone, setIsDone] = useState<boolean>(false)

  const handleReplay = () => {
    setIsThinking(true)
    setVisibleSteps(0)
    setIsDone(false)
    if (tlRef.current) {
      tlRef.current.restart()
    }
  }

  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger)

    const ctx = gsap.context(() => {
      // Create paused timeline
      const tl = gsap.timeline({
        paused: true,
        onStart: () => {
          setIsThinking(true)
          setVisibleSteps(0)
          setIsDone(false)
        },
        onComplete: () => {
          setIsThinking(false)
          setIsDone(true)
        },
      })

      // 1. Fade & lift user bubble
      tl.fromTo(
        userBubbleRef.current,
        { opacity: 0, y: 24 },
        { opacity: 1, y: 0, duration: 0.7, ease: "power3.out" }
      )

      // 2. Fade & lift thinking block
      tl.fromTo(
        thinkingCardRef.current,
        { opacity: 0, y: 24 },
        { opacity: 1, y: 0, duration: 0.7, ease: "power3.out" },
        "-=0.3"
      )

      // 3. Staggered reveal of thinking steps
      THINKING_STEPS.forEach((_, idx) => {
        tl.to(
          {},
          {
            duration: 0.1,
            onStart: () => {
              setVisibleSteps(idx + 1)
            },
          }
        )
        tl.fromTo(
          `.thinking-step-${idx}`,
          { opacity: 0, x: -12 },
          { opacity: 1, x: 0, duration: 0.45, ease: "power2.out" }
        )
      })

      // 4. Staggered reveal of right-side inspiration cards
      INSPIRATIONS.forEach((_, idx) => {
        tl.fromTo(
          `.inspiration-card-${idx}`,
          { opacity: 0, y: 32 },
          { opacity: 1, y: 0, duration: 0.8, ease: "power4.out" },
          idx === 0 ? "+=0.3" : "-=0.55"
        )
      })

      tlRef.current = tl

      // ScrollTrigger triggers the animation once it enters the viewport
      ScrollTrigger.create({
        trigger: sectionRef.current,
        start: "top 72%",
        onEnter: () => {
          if (tl.progress() === 0) {
            tl.play()
          }
        },
      })
    }, sectionRef)

    return () => {
      ctx.revert()
    }
  }, [])

  return (
    <section
      id="agent"
      ref={sectionRef}
      className="relative border-t border-border bg-paper py-24 sm:py-32 overflow-hidden"
    >
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        {/* Top Header Section */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-16">
          <div className="max-w-2xl">
            <span className="font-mono text-xs uppercase tracking-[0.25em] text-vermilion">
              Agent · 策划层
            </span>
            <h2 className="mt-4 font-heading text-4xl font-medium leading-[1.15] tracking-tight text-ink text-balance sm:text-5xl">
              先把灵感想透，再开始做
            </h2>
            <p className="mt-5 text-base sm:text-lg text-foreground/70 leading-relaxed text-pretty">
              人与 Agent 深度对谈，将粗糙的想法发散、校验、咬合成一集集故事大纲。在工作流开始运转之前，创意已在策划层稳稳落地。
            </p>
          </div>
          <div className="shrink-0">
            <button
              onClick={handleReplay}
              className="group inline-flex items-center gap-2 rounded-full border border-border bg-card px-4.5 py-2 font-mono text-xs text-ink transition-all hover:border-vermilion hover:text-vermilion hover:shadow-xs active:scale-[0.98]"
            >
              <RotateCcw className="h-3.5 w-3.5 transition-transform duration-300 group-hover:rotate-[-60deg]" />
              <span>重新演示 / Replay</span>
            </button>
          </div>
        </div>

        {/* Dynamic Display Area */}
        <div ref={containerRef} className="grid gap-12 lg:grid-cols-12 items-start">
          {/* Left Column: Dialog window */}
          <div className="lg:col-span-6 space-y-6">
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <div className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-vermilion animate-pulse" />
                <span className="font-mono text-xs uppercase tracking-wider text-ink/80">
                  对话窗口 / Chat Window
                </span>
              </div>
              <span className="font-mono text-[10px] text-muted-foreground uppercase">
                人机协作中
              </span>
            </div>

            {/* Chat Sandbox */}
            <div className="rounded-3xl border border-border bg-card p-6 sm:p-8 space-y-8 shadow-xs">
              {/* User Bubble */}
              <div ref={userBubbleRef} className="flex gap-4 opacity-0">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-[11px] font-bold text-paper font-mono">
                  U
                </div>
                <div className="space-y-1.5 flex-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] text-muted-foreground font-semibold">
                      你 / User
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground/45">
                      Prompt
                    </span>
                  </div>
                  <div className="rounded-2xl rounded-tl-none border border-border bg-paper p-4 text-sm text-ink leading-relaxed shadow-2xs max-w-[95%]">
                    {USER_PROMPT}
                  </div>
                </div>
              </div>

              {/* Agent Thinking Card */}
              <div ref={thinkingCardRef} className="flex gap-4 opacity-0">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-vermilion text-paper">
                  <Brain className="h-4 w-4" />
                </div>
                <div className="space-y-3.5 flex-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] text-vermilion font-bold tracking-wider">
                      AGENT · 策划助手
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground/45">
                      Thinking
                    </span>
                  </div>

                  <div className="rounded-2xl rounded-tl-none border border-border bg-paper p-5 text-sm text-ink shadow-2xs space-y-4">
                    {/* Status Header */}
                    <div className="flex items-center justify-between border-b border-border/60 pb-3">
                      <div className="flex items-center gap-2">
                        {isThinking ? (
                          <div className="h-3 w-3 animate-spin text-vermilion">
                            <svg className="h-full w-full" fill="none" viewBox="0 0 24 24">
                              <circle
                                className="opacity-25"
                                cx="12"
                                cy="12"
                                r="10"
                                stroke="currentColor"
                                strokeWidth="4"
                              />
                              <path
                                className="opacity-75"
                                fill="currentColor"
                                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                              />
                            </svg>
                          </div>
                        ) : (
                          <span className="h-1.5 w-1.5 rounded-full bg-vermilion" />
                        )}
                        <span className="font-mono text-xs font-semibold text-ink">
                          {isThinking ? "Agent 正在推理..." : "思考完毕，已串联灵感线"}
                        </span>
                      </div>
                      <span className="font-mono text-[10px] text-muted-foreground/60">
                        {visibleSteps} / {THINKING_STEPS.length} 步骤
                      </span>
                    </div>

                    {/* Step Entries */}
                    <div className="space-y-3.5">
                      {THINKING_STEPS.map((step, idx) => {
                        const isCompleted = idx < visibleSteps
                        const isCurrent = idx === visibleSteps - 1

                        let StepIcon = Brain
                        if (idx === 0) StepIcon = Brain
                        else if (idx === 1) StepIcon = Sparkles
                        else if (idx === 2) StepIcon = Link2
                        else if (idx === 3) StepIcon = ArrowRight

                        const separator = step.includes(":") ? ":" : "："
                        const parts = step.split(separator)
                        const title = parts[0]
                        const content = parts.slice(1).join(separator)

                        return (
                          <div
                            key={idx}
                            className={`thinking-step-${idx} opacity-0 flex items-start gap-3 transition-colors duration-300 ${
                              isCompleted ? "text-ink" : "text-muted-foreground/20"
                            }`}
                          >
                            <div
                              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-all duration-300 ${
                                isCurrent
                                  ? "border-vermilion bg-vermilion/5 text-vermilion"
                                  : isCompleted
                                    ? "border-border bg-card text-muted-foreground"
                                    : "border-border/10 text-muted-foreground/10"
                              }`}
                            >
                              <StepIcon className="h-3 w-3" />
                            </div>
                            <div className="flex-1 leading-relaxed text-xs">
                              <span
                                className={`font-semibold mr-1 transition-colors duration-300 font-mono ${
                                  isCurrent
                                    ? "text-vermilion"
                                    : isCompleted
                                      ? "text-ink"
                                      : "text-muted-foreground/20"
                                }`}
                              >
                                {title}
                                {separator}
                              </span>
                              <span
                                className={`transition-colors duration-300 ${
                                  isCompleted ? "text-foreground/80" : "text-muted-foreground/10"
                                }`}
                              >
                                {content}
                              </span>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Inspiration Cards */}
          <div className="lg:col-span-6 space-y-6">
            <div className="flex items-center justify-between border-b border-border/60 pb-3">
              <div className="flex items-center gap-2">
                <span
                  className={`h-1.5 w-1.5 rounded-full transition-colors duration-500 ${
                    isDone ? "bg-vermilion animate-pulse" : "bg-muted-foreground/20"
                  }`}
                />
                <span className="font-mono text-xs uppercase tracking-wider text-ink/80">
                  灵感产出 / Inspirations
                </span>
              </div>
              <span className="font-mono text-[10px] text-muted-foreground uppercase">
                {isDone ? "已生成 3 组" : "计算中 / PENDING"}
              </span>
            </div>

            {/* Cards Stack */}
            <div className="space-y-6">
              {INSPIRATIONS.map((insp, idx) => {
                const isRed = insp.relationKind === "呼应" || insp.relationKind === "承接"
                const badgeClass = isRed
                  ? "text-vermilion border-vermilion/40 bg-vermilion/5"
                  : "text-muted-foreground border-border bg-card"

                return (
                  <div
                    key={idx}
                    className={`inspiration-card-${idx} opacity-0 group relative overflow-hidden rounded-2xl border border-border bg-card p-6 transition-all duration-300 hover:border-vermilion hover:shadow-xs`}
                  >
                    {/* Card Header: Ep No & Relation */}
                    <div className="flex items-center justify-between gap-4 mb-4">
                      <span className="font-mono text-xs font-bold text-muted-foreground">
                        EP.{insp.ep}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-medium tracking-wider transition-all duration-300 ${badgeClass}`}
                      >
                        {insp.relationKind} · {insp.relation}
                      </span>
                    </div>

                    {/* Role Character - Serif styling */}
                    <h3 className="font-heading text-2xl font-medium text-ink group-hover:text-vermilion transition-colors duration-300">
                      {insp.role}
                    </h3>

                    {/* Specific angle description */}
                    <p className="mt-2.5 text-sm text-foreground/70 leading-relaxed">
                      {insp.angle}
                    </p>

                    {/* Connective Hook to next ep */}
                    {insp.hook && insp.hook !== "—" && (
                      <div className="flex items-center gap-2 mt-4 pt-3.5 border-t border-border/30 text-xs text-muted-foreground/80 font-mono">
                        <Link2 className="h-3.5 w-3.5 text-vermilion/60 shrink-0" />
                        <span>{insp.hook.replace("下期:", "下一集: ")}</span>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
