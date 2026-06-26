"use client"

import { useEffect, useRef, useState, useCallback } from "react"
import Image from "next/image"
import { gsap } from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"
import {
  Sparkles,
  FileText,
  Image as ImageIcon,
  AudioLines,
  Clapperboard,
  Film,
  Send,
  Cpu,
} from "lucide-react"
import {
  WF_NODES,
  WF_EDGES,
  type CanvasNode,
  type NodeIcon,
} from "@/lib/workflow-data"

const DESIGN_W = 1360
const DESIGN_H = 560
const NODE_W = 220
const NODE_H = 88

const icons: Record<NodeIcon, React.ComponentType<{ className?: string }>> = {
  Sparkles,
  FileText,
  Image: ImageIcon,
  AudioLines,
  Clapperboard,
  Film,
  Send,
}

// 自动演示的推进顺序
const ORDER = ["trigger", "script", "image", "voice", "edit", "final"] as const
const byId = (id: string) => WF_NODES.find((n) => n.id === id)!

function center(n: CanvasNode) {
  return { cx: n.x + NODE_W / 2, cy: n.y + NODE_H / 2 }
}

// 两节点间的水平贝塞尔曲线
function edgePath(a: CanvasNode, b: CanvasNode) {
  const from = { x: a.x + NODE_W, y: a.y + NODE_H / 2 }
  const to = { x: b.x, y: b.y + NODE_H / 2 }
  const dx = Math.max(40, (to.x - from.x) * 0.5)
  return `M ${from.x} ${from.y} C ${from.x + dx} ${from.y}, ${to.x - dx} ${to.y}, ${to.x} ${to.y}`
}

type Status = "done" | "running" | "queued"

export function WorkflowShowcase() {
  const sectionRef = useRef<HTMLElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const stageWrapRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)

  const [doneSet, setDoneSet] = useState<Set<string>>(new Set())
  const [running, setRunning] = useState<string | null>(null)
  const [selected, setSelected] = useState<string>("image")
  const userPicked = useRef(false)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])

  // 缩放：固定设计尺寸的舞台等比适配容器宽度
  useEffect(() => {
    const wrap = stageWrapRef.current
    if (!wrap) return
    const ro = new ResizeObserver(() => {
      const w = wrap.clientWidth
      setScale(Math.min(1, w / DESIGN_W))
    })
    ro.observe(wrap)
    return () => ro.disconnect()
  }, [])

  const play = useCallback(() => {
    timers.current.forEach(clearTimeout)
    timers.current = []
    setDoneSet(new Set())
    setRunning(null)
    userPicked.current = false
    let t = 300
    ORDER.forEach((id, i) => {
      timers.current.push(
        setTimeout(() => {
          setRunning(id)
          if (!userPicked.current) setSelected(id)
        }, t),
      )
      t += i === 0 ? 700 : 1250
      timers.current.push(
        setTimeout(() => {
          setDoneSet((prev) => new Set(prev).add(id))
          setRunning(null)
        }, t),
      )
      t += 180
    })
  }, [])

  // 滚动进入视野时开始演示 + 杂志式入场/视差
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger)
    const ctx = gsap.context(() => {
      gsap.from("[data-wf-head] > *", {
        y: 36,
        opacity: 0,
        duration: 0.9,
        ease: "power3.out",
        stagger: 0.12,
        scrollTrigger: { trigger: sectionRef.current, start: "top 72%" },
      })
      gsap.from(frameRef.current, {
        y: 70,
        opacity: 0,
        duration: 1,
        ease: "power3.out",
        scrollTrigger: {
          trigger: frameRef.current,
          start: "top 82%",
          onEnter: () => play(),
        },
      })
      // 视差：画布框随滚动轻微上浮
      gsap.to(frameRef.current, {
        yPercent: -6,
        ease: "none",
        scrollTrigger: {
          trigger: sectionRef.current,
          start: "top bottom",
          end: "bottom top",
          scrub: 1,
        },
      })
    }, sectionRef)
    return () => {
      ctx.revert()
      timers.current.forEach(clearTimeout)
    }
  }, [play])

  const statusOf = (id: string): Status =>
    running === id ? "running" : doneSet.has(id) ? "done" : "queued"

  const cur = byId(selected)
  const Icon = icons[cur.icon]

  return (
    <section
      ref={sectionRef}
      id="workflow"
      className="relative overflow-hidden border-t border-border py-24 sm:py-32"
    >
      {/* 杂志式标题：左对齐、大字、留白 */}
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div data-wf-head className="max-w-3xl">
          <span className="font-mono text-xs uppercase tracking-[0.3em] text-vermilion">
            Agentic Workflow · 制作层
          </span>
          <h2 className="mt-5 font-heading text-4xl font-medium leading-[1.08] tracking-tight text-ink text-balance sm:text-6xl">
            一条灵感,在画布上
            <br className="hidden sm:block" />
            自己长成一条成片
          </h2>
          <p className="mt-6 max-w-xl leading-relaxed text-foreground/65 text-pretty">
            点开任意节点,看它此刻在调用什么工具、想什么、产出了什么。
            节点既可以是确定执行的工具,也可以是会自己思考、发散的 Agent。
          </p>
        </div>

        {/* 画布框 */}
        <div
          ref={frameRef}
          className="relative mt-14 overflow-hidden rounded-[28px] border border-border bg-card/50 shadow-[0_50px_120px_-50px_rgba(44,37,25,0.55)]"
        >
          {/* 点阵底纹 + 顶部状态条 */}
          <div className="dot-grid pointer-events-none absolute inset-0 opacity-60" />
          <div className="relative flex items-center justify-between border-b border-border/70 px-5 py-3">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-vermilion" />
              <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
                EP.07 白帝城托孤 · 运行中
              </span>
            </div>
            <button
              onClick={play}
              className="rounded-full border border-border px-3 py-1 font-mono text-[11px] uppercase tracking-[0.15em] text-muted-foreground transition-colors hover:border-vermilion hover:text-vermilion"
            >
              重新演示
            </button>
          </div>

          {/* 缩放舞台：包裹层预留缩放后的高度，舞台绝对定位再 scale */}
          <div
            ref={stageWrapRef}
            className="relative w-full"
            style={{ height: DESIGN_H * scale }}
          >
            <div
              className="absolute left-0 top-0"
              style={{
                width: DESIGN_W,
                height: DESIGN_H,
                transform: `scale(${scale})`,
                transformOrigin: "top left",
              }}
            >
              {/* 连线 */}
              <svg
                className="pointer-events-none absolute inset-0"
                width={DESIGN_W}
                height={DESIGN_H}
                viewBox={`0 0 ${DESIGN_W} ${DESIGN_H}`}
                fill="none"
              >
                {WF_EDGES.map((e) => {
                  const a = byId(e.from)
                  const b = byId(e.to)
                  const active =
                    doneSet.has(e.from) &&
                    (doneSet.has(e.to) || running === e.to)
                  return (
                    <path
                      key={`${e.from}-${e.to}`}
                      d={edgePath(a, b)}
                      stroke={
                        active ? "var(--vermilion)" : "var(--border)"
                      }
                      strokeWidth={active ? 2 : 1.5}
                      strokeDasharray={active ? "6 7" : undefined}
                      className={active ? "edge-flow" : undefined}
                      opacity={active ? 1 : 0.7}
                    />
                  )
                })}
              </svg>

              {/* 节点 */}
              {WF_NODES.map((n) => {
                const st = statusOf(n.id)
                const NIcon = icons[n.icon]
                const isSel = selected === n.id
                return (
                  <button
                    key={n.id}
                    onClick={() => {
                      userPicked.current = true
                      setSelected(n.id)
                    }}
                    style={{
                      left: n.x,
                      top: n.y,
                      width: NODE_W,
                      height: NODE_H,
                    }}
                    className={`absolute flex items-center gap-3 rounded-2xl border bg-background px-4 text-left transition-all duration-300 ${
                      isSel
                        ? "border-vermilion shadow-[0_18px_40px_-18px_rgba(219,70,28,0.45)]"
                        : "border-border hover:border-vermilion/50"
                    } ${st === "queued" ? "opacity-55" : "opacity-100"}`}
                  >
                    <span
                      className={`relative flex size-11 shrink-0 items-center justify-center rounded-xl ${
                        st === "queued"
                          ? "bg-muted text-muted-foreground"
                          : "bg-ink text-paper"
                      }`}
                    >
                      <NIcon className="size-5" />
                      {st === "running" && (
                        <span className="absolute inset-0 animate-ping rounded-xl border-2 border-vermilion" />
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                        {n.kind === "Agent" ? (
                          <Cpu className="size-3 text-vermilion" />
                        ) : null}
                        {n.kind}
                      </span>
                      <span className="mt-0.5 block truncate text-[15px] font-medium text-ink">
                        {n.label}
                      </span>
                      <span
                        className={`mt-0.5 block text-[11px] ${
                          st === "running"
                            ? "text-vermilion"
                            : st === "done"
                              ? "text-foreground/50"
                              : "text-muted-foreground"
                        }`}
                      >
                        {st === "running"
                          ? n.progress
                            ? `运行中 · ${n.progress}%`
                            : "运行中…"
                          : st === "done"
                            ? "已完成"
                            : "排队中"}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* 节点检视器 */}
          <div className="relative border-t border-border bg-background/70 px-5 py-6 backdrop-blur sm:px-8">
            <div className="grid gap-8 lg:grid-cols-[1.1fr_1fr]">
              {/* 左：调用 + 思考 */}
              <div>
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-lg bg-ink text-paper">
                    <Icon className="size-4" />
                  </span>
                  <div>
                    <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-vermilion">
                      {cur.tool}
                    </p>
                    <h3 className="font-heading text-xl font-medium text-ink">
                      {cur.label}
                      <span className="ml-2 align-middle font-sans text-[11px] font-normal text-muted-foreground">
                        {cur.kind}
                      </span>
                    </h3>
                  </div>
                </div>
                {cur.upstream && (
                  <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
                    上游输入 · {cur.upstream}
                  </p>
                )}
                <p className="mt-2 leading-relaxed text-foreground/80 text-pretty">
                  <span className="text-vermilion">思考 · </span>
                  {cur.thinking}
                </p>
                {cur.images && (
                  <div className="mt-5 flex gap-3">
                    {cur.images.map((src) => (
                      <div
                        key={src}
                        className="relative h-24 w-16 overflow-hidden rounded-lg border border-border"
                      >
                        <Image
                          src={src}
                          alt={`${cur.label} 产出画面`}
                          fill
                          sizes="64px"
                          className="object-cover"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 右：产出 */}
              <div className="rounded-2xl border border-border bg-card/60 p-5">
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
                  产出
                </p>
                <dl className="mt-3 space-y-3">
                  {cur.output.map((o) => (
                    <div
                      key={o.label}
                      className="grid grid-cols-[64px_1fr] gap-3 border-b border-border/60 pb-3 last:border-0 last:pb-0"
                    >
                      <dt className="font-mono text-[11px] uppercase tracking-[0.12em] text-vermilion">
                        {o.label}
                      </dt>
                      <dd className="text-[14px] leading-relaxed text-foreground/85 text-pretty">
                        {o.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
