'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { motion } from 'motion/react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { Reveal } from '@/components/reveal'

export function CtaFooter() {
  const markRef = useRef<HTMLDivElement>(null)

  // 超大字标随滚动轻微上浮（苹果式视差）
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger)
    const ctx = gsap.context(() => {
      gsap.to(markRef.current, {
        yPercent: -18,
        ease: 'none',
        scrollTrigger: {
          trigger: markRef.current,
          start: 'top bottom',
          end: 'bottom bottom',
          scrub: 1,
        },
      })
    })
    return () => ctx.revert()
  }, [])

  return (
    <footer className="relative overflow-hidden border-t border-border bg-ink text-[color:var(--paper)]">
      <div className="mx-auto max-w-7xl px-5 py-28 sm:px-8 sm:py-36">
        <Reveal>
          <span className="text-xs uppercase tracking-[0.3em] text-[color:var(--paper)]/50">
            说出第一个想法
          </span>
        </Reveal>
        <Reveal delay={1}>
          <h2 className="mt-6 max-w-3xl font-heading text-4xl font-medium leading-[1.1] tracking-tight text-balance sm:text-6xl">
            你只管想,
            <span className="italic text-[color:var(--vermilion)]">
              剩下的交给它
            </span>
            。
          </h2>
        </Reveal>
        <Reveal delay={2}>
          <p className="mt-6 max-w-xl leading-relaxed text-[color:var(--paper)]/70">
            难的从来不是做一条视频,而是持续地想出一条条有钩子、不重复的好内容,并稳定地把它们做出来。Inspira
            把想的交给会对话的 Agent,把做的交给自动跑的工作流——你只需要说出那个想法。
          </p>
        </Reveal>
        <Reveal delay={3}>
          <div className="mt-10 flex flex-wrap gap-4">
            <Link
              href="/register"
              className="rounded-full bg-[color:var(--paper)] px-7 py-3.5 text-sm font-medium text-ink transition-transform hover:-translate-y-0.5"
            >
              免费开始策划
            </Link>
            <Link
              href="/login"
              className="rounded-full border border-[color:var(--paper)]/30 px-7 py-3.5 text-sm text-[color:var(--paper)] transition-colors hover:border-[color:var(--paper)]"
            >
              登录已有账号
            </Link>
          </div>
        </Reveal>
      </div>

      {/* oversized wordmark — 外层 GSAP 视差，内层 motion 入场，分离不冲突 */}
      <div ref={markRef} className="pointer-events-none select-none">
        <motion.div
          initial={{ opacity: 0, y: 40 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }}
          className="px-4"
        >
          <span className="block translate-y-[18%] text-center font-heading text-[28vw] font-semibold leading-none tracking-tighter text-[color:var(--paper)]/10">
            Inspira
          </span>
        </motion.div>
      </div>

      <div className="border-t border-[color:var(--paper)]/10">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-5 py-6 text-xs text-[color:var(--paper)]/50 sm:flex-row sm:px-8">
          <span>© 2026 Inspira · 想法是最重要的东西</span>
          <span className="flex gap-6">
            <a href="#inspirations" className="hover:text-[color:var(--paper)]">
              灵感
            </a>
            <a href="#how" className="hover:text-[color:var(--paper)]">
              怎么做
            </a>
            <a href="#workflow" className="hover:text-[color:var(--paper)]">
              演示
            </a>
            <a href="#works" className="hover:text-[color:var(--paper)]">
              作品
            </a>
          </span>
        </div>
      </div>
    </footer>
  )
}
