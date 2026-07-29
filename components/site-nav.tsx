"use client"

// OpenTV 极简导航(Active Theory 式):左字标 + 右下划线链接,通体 mix-blend-difference
// 保证压在任何画面上都可读。没有胶囊、没有底色——导航退后,画面为主。
import Link from "next/link"
import { motion } from "motion/react"

export function SiteNav() {
  return (
    <header className="fixed inset-x-0 top-0 z-50 mix-blend-difference">
      <motion.nav
        initial={{ y: -16, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.8, delay: 1.5, ease: [0.16, 1, 0.3, 1] }}
        className="flex items-center justify-between px-6 py-6 text-white sm:px-12"
      >
        <Link href="/" className="flex items-center gap-2.5">
          <span className="relative flex h-4 w-4 items-center justify-center">
            <span className="absolute inset-0 rounded-full border border-white" />
            <span className="h-1.5 w-1.5 rounded-full bg-white" />
          </span>
          <span className="text-base font-semibold tracking-tight">OpenTV</span>
        </Link>

        <div className="flex items-center gap-7 text-sm">
          <a href="#build" className="hidden opacity-70 transition-opacity hover:opacity-100 sm:inline">
            怎么做
          </a>
          <Link href="/login" className="hidden opacity-70 transition-opacity hover:opacity-100 sm:inline">
            登录
          </Link>
          <Link
            href="/register"
            className="border-b border-white pb-0.5 font-medium transition-opacity hover:opacity-70"
          >
            开始创作
          </Link>
        </div>
      </motion.nav>
    </header>
  )
}
