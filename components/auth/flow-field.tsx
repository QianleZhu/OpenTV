"use client"

// 登录页左栏的「信号流」:一束流线从左(想法)流向右(成片)。
// 流动感的三个来源:
//   ① 行进波:两层正弦向右传播(不是原地抖)
//   ② 液体惯性:每个采样点对目标位置做时间阻尼——弯曲是「渗」进去、「淌」回来的
//   ③ 真曲线:Catmull-Rom → 三次贝塞尔,零棱角;鼠标斥力沿径向连续衰减(无中线跳变)
// 纯 SVG + rAF;reduced-motion / 触屏降级为静态曲线。

import { useEffect, useRef } from "react"

const W = 820
const H = 1040
const LINES = 13
const PTS = 21
const DASH_IDX = [1, 4, 7, 10] // 这些线上叠一条蓝色流动虚线

export function FlowField() {
  const svgRef = useRef<SVGSVGElement>(null)

  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const coarse = window.matchMedia("(pointer: coarse)").matches
    const solids = [...svg.querySelectorAll<SVGPathElement>("path[data-flow]")]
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
    const host = svg.closest("aside") ?? svg
    if (!coarse && !reduced) {
      host.addEventListener("mousemove", toSvg as EventListener, { passive: true })
      host.addEventListener("mouseleave", onLeave)
    }

    // 每条线的当前 y(持久化,做逐点阻尼 = 液体惯性)
    const xs = Array.from({ length: PTS }, (_, p) => (p / (PTS - 1)) * W)
    const ys: Float32Array[] = Array.from({ length: LINES }, (_, i) => {
      const base = 130 + (i * (H - 260)) / (LINES - 1)
      return new Float32Array(PTS).fill(base)
    })

    /// 目标 y:基线 + 两层向右行进波 + 鼠标径向斥力(高斯衰减,连续无跳变)
    const targetY = (i: number, p: number, t: number): number => {
      const base = 130 + (i * (H - 260)) / (LINES - 1)
      const x = xs[p]
      let y =
        base +
        Math.sin(x * 0.006 - t * 0.85 + i * 1.1) * 16 + // 主波:向右传播
        Math.sin(x * 0.016 - t * 0.35 + i * 0.6) * 6 // 细波:慢速叠加
      const dx = x - mouse.x
      const dy = y - mouse.y
      const dist = Math.sqrt(dx * dx + dy * dy) + 1e-4
      // 径向推开(只取 y 分量):dy/dist 在中线附近平滑过零,不会突然翻向
      y += (dy / dist) * 70 * Math.exp(-(dist * dist) / (2 * 150 * 150))
      return y
    }

    /// Catmull-Rom → 三次贝塞尔:把采样点串成顺滑曲线
    const toPath = (arr: Float32Array): string => {
      let d = `M${xs[0].toFixed(1)} ${arr[0].toFixed(1)}`
      for (let p = 0; p < PTS - 1; p++) {
        const p0 = Math.max(p - 1, 0)
        const p3 = Math.min(p + 2, PTS - 1)
        const c1x = xs[p] + (xs[p + 1] - xs[p0]) / 6
        const c1y = arr[p] + (arr[p + 1] - arr[p0]) / 6
        const c2x = xs[p + 1] - (xs[p3] - xs[p]) / 6
        const c2y = arr[p + 1] - (arr[p3] - arr[p]) / 6
        d += `C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${xs[p + 1].toFixed(1)} ${arr[p + 1].toFixed(1)}`
      }
      return d
    }

    let raf = 0
    let dashOffset = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.1)
      last = now
      const t = now / 1000
      const fMouse = 1 - Math.pow(1 - 0.1, dt * 60)
      mouse.x += (mouse.tx - mouse.x) * fMouse
      mouse.y += (mouse.ty - mouse.y) * fMouse

      // 逐点阻尼:弯曲「渗」进去(0.1),回弹「淌」回来——液体惯性
      const fPt = 1 - Math.pow(1 - 0.1, dt * 60)
      const ds: string[] = new Array(LINES)
      for (let i = 0; i < LINES; i++) {
        const arr = ys[i]
        for (let p = 0; p < PTS; p++) arr[p] += (targetY(i, p, t) - arr[p]) * fPt
        ds[i] = toPath(arr)
      }
      solids.forEach((el) => el.setAttribute("d", ds[parseInt(el.dataset.flow!, 10)]))
      dashOffset -= dt * 40
      dashes.forEach((el, k) => {
        el.setAttribute("d", ds[parseInt(el.dataset.dash!, 10)])
        el.style.strokeDashoffset = String(dashOffset * (k % 2 === 0 ? 1 : 1.3))
      })
      raf = requestAnimationFrame(tick)
    }

    if (reduced) {
      // 静态一帧(无行进波相位)
      const ds: string[] = new Array(LINES)
      for (let i = 0; i < LINES; i++) {
        for (let p = 0; p < PTS; p++) ys[i][p] = targetY(i, p, 0)
        ds[i] = toPath(ys[i])
      }
      solids.forEach((el) => el.setAttribute("d", ds[parseInt(el.dataset.flow!, 10)]))
      dashes.forEach((el) => el.setAttribute("d", ds[parseInt(el.dataset.dash!, 10)]))
    } else {
      raf = requestAnimationFrame(tick)
    }

    return () => {
      cancelAnimationFrame(raf)
      host.removeEventListener("mousemove", toSvg as EventListener)
      host.removeEventListener("mouseleave", onLeave)
    }
  }, [])

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      aria-hidden
      className="absolute inset-0 h-full w-full"
    >
      {Array.from({ length: LINES }, (_, i) => (
        <path key={i} data-flow={i} fill="none" stroke="oklch(0.205 0 0 / 0.10)" strokeWidth="1.2" strokeLinejoin="round" />
      ))}
      {DASH_IDX.map((i, k) => (
        <path
          key={`d${i}`}
          data-dash={i}
          fill="none"
          stroke="var(--vermilion)"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={k % 2 === 0 ? "5 13" : "3 17"}
          opacity="0.85"
        />
      ))}
    </svg>
  )
}
