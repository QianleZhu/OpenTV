import { expect, it } from "vitest"
import { allocateImages, imageLevel } from "./media-budget"

// 分档边界附近的小幅变化不反复请求相邻档位。
it("按实际显示像素升档，降档留缓冲", () => {
  expect(imageLevel(64, 0)).toBe(96)
  expect(imageLevel(100, 96)).toBe(192)
  expect(imageLevel(95, 192)).toBe(192)
  expect(imageLevel(80, 192)).toBe(96)
  expect(imageLevel(350, 192)).toBe(384)
  expect(imageLevel(1400, 384)).toBe(768)
})

// 混合横竖图按像素而非图片张数计费。
it("500 张图共享预算，排序靠前的同尺寸卡片优先升档", () => {
  const cards = Array.from({ length: 500 }, (_, i) => ({
    target: i < 450 ? 768 : 96, ratio: i % 2 ? 16 / 9 : 9 / 16,
  }))
  const sizes = allocateImages(cards)
  const pixels = sizes.reduce((sum, width, i) => sum + width ** 2 / cards[i].ratio, 0)
  expect(pixels).toBeLessThanOrEqual(24_000_000)
  expect(sizes[1]).toBeGreaterThan(sizes[449])
  expect(sizes.slice(450).every(w => w === 96)).toBe(true)
  expect(allocateImages([{ target: 768, ratio: 1 }])).toEqual([768])
})
