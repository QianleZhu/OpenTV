// 每个 React Flow 实例共用两层观察范围和一个缩放订阅。
import type { useStoreApi } from "@xyflow/react"
import { allocateImages, imageLevel } from "./media-budget"

type Flow = ReturnType<typeof useStoreApi>
type Card = {
  near: boolean
  visible: boolean
  ratio: number
  selected: boolean
  width: number
  resize: boolean
  update: (width: number) => void
  visibility: (visible: boolean) => void
}
const pools = new WeakMap<Element, ReturnType<typeof createPool>>()

// 缩放停止后统一测量卡片，拖动节点时不会逐帧触发布局读取。
function createPool(root: Element, flow: Flow) {
  const cards = new Map<Element, Card>()
  let timer: ReturnType<typeof setTimeout>
  let frame = 0

  // 先读布局再批量写入，外围预取区域只分配最低档。
  function refresh() {
    frame = 0
    const bounds = root.getBoundingClientRect()
    const images = []
    for (const [el, card] of cards) {
      if (!card.near) continue
      if (!card.resize) {
        card.update(768)
        continue
      }
      const rect = el.getBoundingClientRect()
      const distance = Math.hypot(rect.x + rect.width / 2 - bounds.x - bounds.width / 2,
        rect.y + rect.height / 2 - bounds.y - bounds.height / 2)
      images.push({ card, distance, ratio: card.ratio,
        target: card.visible ? imageLevel(rect.width * window.devicePixelRatio, card.width) : 96 })
    }
    images.sort((a, b) => Number(b.card.selected) - Number(a.card.selected)
      || Number(b.card.visible) - Number(a.card.visible) || a.distance - b.distance)
    const widths = allocateImages(images)
    images.forEach(({ card }, i) => {
      card.width = widths[i]
      card.update(card.width)
    })
  }

  // 同一帧多个节点进入视口时只分配一次。
  function schedule() {
    if (!frame) frame = requestAnimationFrame(refresh)
  }

  const visible = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const card = cards.get(entry.target)
      if (!card) continue
      card.visible = entry.isIntersecting
      card.visibility(card.visible)
    }
    schedule()
  }, { root })
  const near = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const card = cards.get(entry.target)
      if (!card) continue
      card.near = entry.isIntersecting
      if (!card.near) card.update(0)
    }
    schedule()
  }, { root, rootMargin: "300px" })
  const unsubscribe = flow.subscribe((state, before) => {
    if (state.transform === before.transform && state.width === before.width && state.height === before.height) return
    clearTimeout(timer)
    timer = setTimeout(schedule, 150)
  })

  // 最后一个节点卸载时释放观察器和 Store 订阅。
  return function register(el: Element, card: Card) {
    cards.set(el, card)
    visible.observe(el)
    near.observe(el)
    return () => {
      cards.delete(el)
      visible.unobserve(el)
      near.unobserve(el)
      if (cards.size) schedule()
      else {
        clearTimeout(timer)
        cancelAnimationFrame(frame)
        unsubscribe()
        pools.delete(root)
      }
    }
  }
}

// 只让同一张画布内的媒体共享预算。
export function observeMedia(el: Element, flow: Flow, options: Omit<Card, "width" | "visible" | "near">) {
  const root = el.closest(".react-flow")
  if (!root) return
  const register = pools.get(root) ?? createPool(root, flow)
  pools.set(root, register)
  return register(el, { ...options, visible: false, near: false, width: 0 })
}
