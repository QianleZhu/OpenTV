// 每张画布共享预览像素预算，按优先级逐档提升，避免少数大图独占预算。
const levels = [96, 192, 384, 768]
const budget = 24_000_000

// 降档留出 15% 缓冲，避免在分界线附近反复换图。
export function imageLevel(pixels: number, previous: number) {
  const target = levels.find(w => w >= pixels) ?? 768
  return previous === target * 2 && pixels > target * 0.85 ? previous : target
}

// 输入按选中、可见、离中心距离排序。预算不足时保留占位。
export function allocateImages(items: { target: number; ratio: number }[]) {
  const widths = items.map(() => 0)
  let remaining = budget
  for (const width of levels) {
    items.forEach(({ target, ratio }, i) => {
      if (target < width) return
      const cost = (width ** 2 - widths[i] ** 2) / ratio
      if (cost > remaining) return
      remaining -= cost
      widths[i] = width
    })
  }
  return widths
}
