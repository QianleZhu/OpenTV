"use client"

// Lenis + GSAP ScrollTrigger 的官方接线(skill 反模式 #7/#20:Lenis 必须是唯一滚动引擎)。
// - autoRaf 关掉,由 gsap.ticker 驱动 lenis.raf → ScrollTrigger.update 挂在 lenis scroll 上
// - 全局 CSS 的 scroll-behavior:smooth 会和 Lenis 打架:落地页挂载期强制 auto,卸载还原
// - prefers-reduced-motion:跳过 Lenis,原生滚动
import { useEffect } from "react"
import Lenis from "lenis"
import { gsap } from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"

export function SmoothScroll() {
  useEffect(() => {
    const html = document.documentElement
    const prevBehavior = html.style.scrollBehavior
    html.style.scrollBehavior = "auto" // 干掉 CSS smooth(globals.css 里是全局的)

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return () => {
        html.style.scrollBehavior = prevBehavior
      }
    }

    gsap.registerPlugin(ScrollTrigger)
    const lenis = new Lenis({ autoRaf: false, duration: 1.15, touchMultiplier: 1.4 })
    lenis.on("scroll", ScrollTrigger.update)
    const tick = (time: number) => lenis.raf(time * 1000)
    gsap.ticker.add(tick)
    gsap.ticker.lagSmoothing(0)

    return () => {
      gsap.ticker.remove(tick)
      lenis.destroy()
      html.style.scrollBehavior = prevBehavior
    }
  }, [])

  return null
}
