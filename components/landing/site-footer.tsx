"use client"

// 收尾 CTA + 页脚:浅色编辑式,与全站一致。
import Link from "next/link"
import { motion } from "motion/react"
import { ArrowRight } from "lucide-react"

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-background">
      <div className="mx-auto max-w-6xl px-6 py-24 sm:px-10 sm:py-32">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-90px" }}
          transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
        >
          <p className="font-mono text-xs uppercase tracking-[0.28em] text-vermilion">开始</p>
          <h2 className="mt-5 text-balance text-4xl font-semibold leading-tight tracking-tight text-ink sm:text-5xl">
            现在就开一块画布。
          </h2>
          <p className="mt-4 max-w-md text-pretty text-base leading-relaxed text-muted-foreground">
            第一集,从你的一句话开始。
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-4">
            <Link
              href="/register"
              className="group inline-flex items-center gap-2 rounded-full bg-ink px-6 py-3 text-sm font-medium text-paper transition-transform hover:-translate-y-0.5"
            >
              免费开始
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center rounded-full border border-border bg-card px-6 py-3 text-sm text-foreground/80 transition-colors hover:border-foreground/25 hover:text-ink"
            >
              登录
            </Link>
          </div>
        </motion.div>

        <div className="mt-20 flex flex-col items-start justify-between gap-4 border-t border-border pt-8 sm:flex-row sm:items-center">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="relative flex h-4 w-4 items-center justify-center">
              <span className="absolute inset-0 rounded-full border border-vermilion" />
              <span className="h-1.5 w-1.5 rounded-full bg-vermilion" />
            </span>
            <span className="text-base font-semibold tracking-tight text-ink">OpenTV</span>
          </Link>
          <p className="text-xs text-muted-foreground">© {new Date().getFullYear()} OpenTV · 把想法做成一整季短片。</p>
        </div>
      </div>
    </footer>
  )
}
