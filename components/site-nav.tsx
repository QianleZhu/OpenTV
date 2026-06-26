"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { motion } from "motion/react"

const links = [
  { id: "inspirations", label: "灵感" },
  { id: "how", label: "怎么做" },
  { id: "workflow", label: "演示" },
  { id: "works", label: "作品" },
]

export function SiteNav() {
  const [active, setActive] = useState<string>("inspirations")
  const [hovered, setHovered] = useState<string | null>(null)
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40)
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(entry.target.id)
        }
      },
      { rootMargin: "-45% 0px -50% 0px" },
    )
    links.forEach((l) => {
      const el = document.getElementById(l.id)
      if (el) observer.observe(el)
    })

    return () => {
      window.removeEventListener("scroll", onScroll)
      observer.disconnect()
    }
  }, [])

  const highlight = hovered ?? active

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center px-4">
      <motion.nav
        initial={{ y: -28, opacity: 0 }}
        animate={{ y: scrolled ? 8 : 16, opacity: 1 }}
        transition={{ type: "spring", stiffness: 320, damping: 30 }}
        className="pointer-events-auto flex items-center gap-1 rounded-full border border-border/70 bg-card/80 p-1.5 shadow-[0_8px_30px_-12px_rgba(0,0,0,0.25)] backdrop-blur-xl sm:gap-2"
      >
        {/* brand */}
        <Link
          href="/"
          className="flex items-center gap-2 rounded-full px-4 py-2"
        >
          <span className="h-2 w-2 rounded-full bg-vermilion" />
          <span className="font-heading text-lg font-semibold tracking-tight text-ink">
            Inspira
          </span>
        </Link>

        <span className="mx-1 hidden h-5 w-px bg-border/80 sm:block" />

        {/* nav with sliding pill */}
        <div
          className="relative hidden items-center sm:flex"
          onMouseLeave={() => setHovered(null)}
        >
          {links.map((l) => (
            <a
              key={l.id}
              href={`#${l.id}`}
              onMouseEnter={() => setHovered(l.id)}
              className="relative px-4 py-2 text-sm transition-colors duration-200"
            >
              {highlight === l.id && (
                <motion.span
                  layoutId="nav-pill"
                  className="absolute inset-0 rounded-full bg-ink"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                />
              )}
              <span
                className={`relative z-10 ${
                  highlight === l.id ? "text-paper" : "text-foreground/70"
                }`}
              >
                {l.label}
              </span>
            </a>
          ))}
        </div>

        <span className="mx-1 hidden h-5 w-px bg-border/80 sm:block" />

        {/* actions */}
        <Link
          href="/login"
          className="hidden rounded-full px-4 py-2 text-sm text-foreground/80 transition-colors hover:text-ink sm:inline-block"
        >
          登录
        </Link>
        <Link
          href="/register"
          className="rounded-full bg-vermilion px-4 py-2 text-sm font-medium text-paper transition-transform hover:-translate-y-0.5"
        >
          免费开始
        </Link>
      </motion.nav>
    </header>
  )
}
