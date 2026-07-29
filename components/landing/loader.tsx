"use client"

// 开场 loader:黑幕上字标逐字浮现 + 细线拉满,随后整幕上移让位(award 站的仪式感开场)。
// 只做视觉节奏(约 1.6s),不真等资源;reduced-motion 直接跳过。
import { useEffect, useRef } from "react"
import { gsap } from "gsap"

export function Loader() {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.style.display = "none"
      return
    }
    const chars = el.querySelectorAll<HTMLElement>("[data-char]")
    const line = el.querySelector<HTMLElement>("[data-line]")
    const tl = gsap.timeline({
      defaults: { ease: "power3.out" },
      onComplete: () => {
        el.style.display = "none"
      },
    })
    tl.fromTo(chars, { yPercent: 110, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.55, stagger: 0.045 })
      .fromTo(line, { scaleX: 0 }, { scaleX: 1, duration: 0.6, ease: "power2.inOut" }, "-=0.25")
      .to(el, { yPercent: -100, duration: 0.75, ease: "power4.inOut", delay: 0.1 })
    return () => {
      tl.kill()
    }
  }, [])

  return (
    <div
      ref={ref}
      aria-hidden
      className="fixed inset-0 z-[80] flex flex-col items-center justify-center gap-5"
      style={{ background: "var(--ov-bg-deep)" }}
    >
      <div className="flex overflow-hidden text-4xl font-semibold tracking-tight sm:text-5xl">
        {"OpenTV".split("").map((c, i) => (
          <span key={i} data-char className="inline-block">
            {c}
          </span>
        ))}
      </div>
      <span data-line className="block h-px w-40 origin-left" style={{ background: "var(--ov-accent)" }} />
    </div>
  )
}
