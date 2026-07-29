"use client"

// 自定义光标(Lusion/Bonhomme 签名):一枚阻尼跟随的细圆环,悬停可点元素时放大。
// 保留原生光标(可用性);mix-blend-difference 保证在亮/暗上都可见。仅 pointer:fine。
import { useEffect, useRef } from "react"

export function Cursor() {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (window.matchMedia("(pointer: coarse)").matches) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const el = ref.current
    if (!el) return

    const pos = { x: window.innerWidth / 2, y: window.innerHeight / 2 }
    const target = { ...pos }
    let scale = 1
    let targetScale = 1
    let visible = false
    let raf = 0
    let last = performance.now()

    const onMove = (e: MouseEvent) => {
      target.x = e.clientX
      target.y = e.clientY
      if (!visible) {
        visible = true
        el.style.opacity = "1"
      }
      const t = e.target as HTMLElement | null
      targetScale = t?.closest("a, button, [role='button']") ? 2.1 : 1
    }
    const onLeave = () => {
      visible = false
      el.style.opacity = "0"
    }
    window.addEventListener("mousemove", onMove, { passive: true })
    document.documentElement.addEventListener("mouseleave", onLeave)

    const loop = (now: number) => {
      const delta = Math.min((now - last) / 1000, 0.1)
      last = now
      const f = 1 - Math.pow(1 - 0.12, delta * 60) // 帧率无关阻尼
      pos.x += (target.x - pos.x) * f
      pos.y += (target.y - pos.y) * f
      scale += (targetScale - scale) * f
      el.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0) translate(-50%, -50%) scale(${scale})`
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener("mousemove", onMove)
      document.documentElement.removeEventListener("mouseleave", onLeave)
    }
  }, [])

  return (
    <div
      ref={ref}
      aria-hidden
      className="pointer-events-none fixed left-0 top-0 z-[90] h-8 w-8 rounded-full border opacity-0 transition-opacity duration-300"
      style={{ borderColor: "#fff", mixBlendMode: "difference" }}
    />
  )
}
