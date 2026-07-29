"use client"

// OpenTV 落地页收尾:大字 CTA + 品牌行。深色,底部一枚青蓝辉光呼应英雄区光圈。
import Link from "next/link"
import { motion } from "motion/react"
import { ArrowRight } from "lucide-react"

export function SiteFooter() {
  return (
    <footer
      className="relative overflow-hidden border-t"
      // 半透明:让固定画布里「隧道尽头的光核」从 CTA 背后透出来(滚到此处 bloom 已满)
      style={{ borderColor: "var(--ov-line)", background: "oklch(0.08 0.01 264 / 0.55)" }}
    >

      <div className="relative mx-auto max-w-7xl px-6 py-28 sm:px-10 sm:py-36">
        <motion.div
          initial={{ opacity: 0, y: 28 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-100px" }}
          transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-3xl"
        >
          <p className="ov-eyebrow">开始</p>
          <h2 className="mt-5 text-balance text-5xl font-semibold leading-[1.03] tracking-tight sm:text-6xl">
            现在就开一块
            <span
              style={{
                // 内联直通:CSS 管线会剥掉 background-clip:text(见 stage.tsx GradText 注释)
                backgroundImage: "linear-gradient(100deg, var(--ov-accent), oklch(0.97 0.02 250))",
                WebkitBackgroundClip: "text",
                backgroundClip: "text",
                WebkitTextFillColor: "transparent",
                color: "transparent",
              }}
            >
              画布
            </span>
            。
          </h2>
          <p className="mt-5 font-serif text-2xl italic" style={{ color: "var(--ov-muted)" }}>
            Your first cut is one idea away.
          </p>
          <div className="mt-10 flex flex-wrap items-center gap-4">
            <Link
              href="/register"
              className="group inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-medium transition-transform hover:-translate-y-0.5"
              style={{ backgroundColor: "var(--ov-accent)", color: "var(--ov-accent-ink)" }}
            >
              免费开始
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-full border px-6 py-3 text-sm"
              style={{ borderColor: "var(--ov-line-strong)", color: "var(--ov-text)" }}
            >
              登录
            </Link>
          </div>
        </motion.div>

        <div className="ov-rule mt-24" />

        <div className="mt-8 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="relative flex h-4 w-4 items-center justify-center">
              <span className="absolute inset-0 rounded-full border" style={{ borderColor: "var(--ov-accent)" }} />
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: "var(--ov-accent)" }} />
            </span>
            <span className="text-base font-semibold tracking-tight">OpenTV</span>
          </Link>
          <p className="text-xs" style={{ color: "var(--ov-faint)" }}>
            © {new Date().getFullYear()} OpenTV · 画布 + Agent + 工作流,把想法做成成片。
          </p>
        </div>
      </div>
    </footer>
  )
}
