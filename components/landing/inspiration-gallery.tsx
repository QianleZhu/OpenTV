"use client"

import { Canvas, useFrame } from "@react-three/fiber"
import { Image as DreiImage } from "@react-three/drei"
import { useRef, useState, Suspense } from "react"
import * as THREE from "three"
import { motion, AnimatePresence } from "motion/react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { PROJECTS } from "./gallery-data"

const lerp = THREE.MathUtils.lerp
const clamp = THREE.MathUtils.clamp

function Card({
  url,
  offset,
  onSelect,
}: {
  url: string
  offset: number
  onSelect: () => void
}) {
  const ref = useRef<THREE.Group>(null)
  const [hover, setHover] = useState(false)

  useFrame(() => {
    const g = ref.current
    if (!g) return
    const active = offset === 0
    const tx = offset * 1.85
    const tz = active ? 0.4 : -Math.abs(offset) * 1.35
    const ry = clamp(-offset * 0.4, -0.6, 0.6)
    const ts = (active ? 1.18 : 0.92) * (hover && !active ? 1.03 : 1)
    g.position.x = lerp(g.position.x, tx, 0.12)
    g.position.z = lerp(g.position.z, tz, 0.12)
    g.position.y = lerp(g.position.y, hover && !active ? 0.08 : 0, 0.12)
    g.rotation.y = lerp(g.rotation.y, ry, 0.12)
    const s = lerp(g.scale.x, ts, 0.12)
    g.scale.setScalar(s)
  })

  return (
    <group
      ref={ref}
      renderOrder={offset === 0 ? 50 : 10 - Math.abs(offset)}
      onClick={(e) => {
        e.stopPropagation()
        onSelect()
      }}
      onPointerOver={(e) => {
        e.stopPropagation()
        setHover(true)
        document.body.style.cursor = "pointer"
      }}
      onPointerOut={() => {
        setHover(false)
        document.body.style.cursor = "auto"
      }}
    >
      <DreiImage
        url={url}
        radius={0.1}
        scale={[1.7, 2.9]}
        transparent
        toneMapped={false}
        color={offset === 0 ? "#ffffff" : "#b9b2a6"}
      />
    </group>
  )
}

function Scene({
  index,
  setIndex,
}: {
  index: number
  setIndex: (i: number) => void
}) {
  return (
    <>
      {PROJECTS.map((p, i) => (
        <Card
          key={p.id}
          url={p.img}
          offset={i - index}
          onSelect={() => setIndex(i)}
        />
      ))}
    </>
  )
}

export function InspirationGallery() {
  const [index, setIndex] = useState(0)
  const drag = useRef({ active: false, startX: 0, moved: 0 })

  const go = (dir: number) =>
    setIndex((i) => clamp(i + dir, 0, PROJECTS.length - 1))

  const current = PROJECTS[index]

  return (
    <div className="relative">
      {/* 3D stage */}
      <div
        className="relative h-[420px] w-full touch-pan-y select-none sm:h-[480px]"
        onPointerDown={(e) => {
          drag.current = { active: true, startX: e.clientX, moved: 0 }
        }}
        onPointerMove={(e) => {
          if (!drag.current.active) return
          const dx = e.clientX - drag.current.startX
          if (Math.abs(dx) > 60) {
            go(dx > 0 ? -1 : 1)
            drag.current.startX = e.clientX
            drag.current.moved += 1
          }
        }}
        onPointerUp={() => {
          drag.current.active = false
        }}
        onPointerLeave={() => {
          drag.current.active = false
        }}
      >
        <Canvas camera={{ position: [0, 0, 6], fov: 42 }} dpr={[1, 2]}>
          <ambientLight intensity={1} />
          <Suspense fallback={null}>
            <Scene index={index} setIndex={setIndex} />
          </Suspense>
        </Canvas>

        {/* arrows */}
        <button
          aria-label="上一个题材"
          onClick={() => go(-1)}
          disabled={index === 0}
          className="absolute left-2 top-1/2 z-10 -translate-y-1/2 rounded-full border border-border bg-card/80 p-2.5 text-ink backdrop-blur transition-opacity hover:border-vermilion disabled:opacity-30 sm:left-6"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <button
          aria-label="下一个题材"
          onClick={() => go(1)}
          disabled={index === PROJECTS.length - 1}
          className="absolute right-2 top-1/2 z-10 -translate-y-1/2 rounded-full border border-border bg-card/80 p-2.5 text-ink backdrop-blur transition-opacity hover:border-vermilion disabled:opacity-30 sm:right-6"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {/* info of focused project */}
      <div className="mx-auto mt-2 max-w-xl px-5 text-center">
        <AnimatePresence mode="wait">
          <motion.div
            key={current.id}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card/70 px-3 py-1 text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
              <span className="h-1.5 w-1.5 rounded-full bg-vermilion" />
              {current.genre} · {current.episodes} 集
            </span>
            <h3 className="mt-4 font-heading text-2xl text-ink sm:text-3xl">
              {current.name}
            </h3>
            <p className="mt-2 text-pretty text-foreground/70">{current.summary}</p>

            {/* 这个 project 的「风格」配置 */}
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {current.style.map((s) => (
                <span
                  key={s}
                  className="rounded-full border border-border bg-card/60 px-2.5 py-1 text-[11px] text-foreground/70"
                >
                  {s}
                </span>
              ))}
            </div>
          </motion.div>
        </AnimatePresence>

        {/* dots */}
        <div className="mt-6 flex items-center justify-center gap-2">
          {PROJECTS.map((p, i) => (
            <button
              key={p.id}
              aria-label={`查看 ${p.name}`}
              onClick={() => setIndex(i)}
              className={`h-1.5 rounded-full transition-all ${
                i === index ? "w-8 bg-vermilion" : "w-1.5 bg-border hover:bg-foreground/40"
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
