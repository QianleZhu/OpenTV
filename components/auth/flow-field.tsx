"use client"

// 登录页左栏的「信号流」:一束 SVG 流线从左(想法)流向右(成片)。
// - 流动:蓝色虚线沿线奔跑(dashoffset)+ 每条线随时间轻微起伏
// - 交互:鼠标靠近,流线被推弯避让(高斯衰减的斥力,rAF 阻尼跟随)
// 纯 SVG + rAF,零依赖;reduced-motion / 触屏 → 静态曲线。

import { useEffect, useRef } from "react"

const W = 820
const H = 1040
const LINES = 13
const PTS = 25 // 每条线采样点数(折线 + 圆角连接,足够顺滑)

export function FlowField() {
  const svgRef = useRef<SVGSVGElement>(null)

  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const coarse = window.matchMedia("(pointer: coarse)").matches
    const paths = [...svg.querySelectorAll<SVGPathElement>("path[data-flow]")]
    const dashes = [...svg.querySelectorAll<SVGPathElement>("path[data-dash]")]

    const mouse = { x: -9999, y: -9999, tx: -9999, ty: -9999 }
    const toSvg = (e: MouseEvent) => {
      const r = svg.getBoundingClientRect()
      mouse.tx = ((e.clientX - r.left) / r.width) * W
      mouse.ty = ((e.clientY - r.top) / r.height) * H
    }
    const onLeave = () => {
      mouse.tx = -9999
      mouse.ty = -9999
    }
    // 在整个左栏(父容器)上监听,交互区域更大
    const host = svg.closest("aside") ?? svg
    if (!coarse && !reduced) {
      host.addEventListener("mousemove", toSvg as EventListener, { passive: true })
      host.addEventListener("mouseleave", onLeave)
    }

    /// 采样一条流线:基线 + 时间起伏 + 鼠标斥力(高斯衰减),返回折线 path d
    const trace = (i: number, t: number): string => {
      const baseY = 130 + (i * (H - 260)) / (LINES - 1)
      let d = ""
      for (let p = 0; p < PTS; p++) {
        const x = (p / (PTS - 1)) * W
        let y = baseY + Math.sin(x * 0.008 + t * 0.7 + i * 1.3) * 13 + Math.sin(x * 0.02 - t * 0.4 + i * 0.7) * 5
        // 鼠标斥力:靠近的点被推开(沿 y 方向),半径 ~150,高斯衰减
        const dx = x - mouse.x
        const dy = y - mouse.y
        const d2 = dx * dx + dy * dy
        const push = 62 * Math.exp(-d2 / (2 * 130 * 130))
        y += (dy >= 0 ? 1 : -1) * push
        d += (p === 0 ? "M" : "L") + x.toFixed(1) + " " + y.toFixed(1)
      }
      return d
    }

    let raf = 0
    let dashOffset = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.1)
      last = now
      const f = 1 - Math.pow(1 - 0.1, dt * 60)
      mouse.x += (mouse.tx - mouse.x) * f
      mouse.y += (mouse.ty - mouse.y) * f
      const t = now / 1000
      paths.forEach((el) => el.setAttribute("d", trace(parseInt(el.dataset.flow!, 10), t)))
      // 蓝色虚线沿线「奔跑」= 流动感
      dashOffset -= dt * 46
      dashes.forEach((el, i) => {
        el.setAttribute("d", trace(parseInt(el.dataset.dash!, 10), t))
        el.style.strokeDashoffset = String(dashOffset * (i % 2 === 0 ? 1 : 1.35))
      })
      raf = requestAnimationFrame(tick)
    }
    if (reduced) {
      // 静态一帧
      paths.forEach((el) => el.setAttribute("d", trace(parseInt(el.dataset.flow!, 10), 0)))
      dashes.forEach((el) => el.setAttribute("d", trace(parseInt(el.dataset.dash!, 10), 0)))
    } else {
      raf = requestAnimationFrame(tick)
    }

    return () => {
      cancelAnimationFrame(raf)
      host.removeEventListener("mousemove", toSvg as EventListener)
      host.removeEventListener("mouseleave", onLeave)
    }
  }, [])

  // 灰细实线打底;每隔几条叠一条蓝色流动虚线(数据流)
  const solidIdx = Array.from({ length: LINES }, (_, i) => i)
  const dashIdx = [1, 4, 7, 10]
  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      aria-hidden
      className="absolute inset-0 h-full w-full"
    >
      {solidIdx.map((i) => (
        <path key={i} data-flow={i} fill="none" stroke="oklch(0.205 0 0 / 0.10)" strokeWidth="1.2" strokeLinejoin="round" />
      ))}
      {dashIdx.map((i) => (
        <path
          key={`d${i}`}
          data-dash={i}
          fill="none"
          stroke="var(--vermilion)"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="5 13"
          opacity="0.85"
        />
      ))}
    </svg>
  )
}
