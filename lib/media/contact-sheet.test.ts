import { describe, expect, it } from "vitest"
import sharp from "sharp"
import { composeContactSheet, formatStamp, gridFor, sheetLayout } from "./contact-sheet"

const BUDGET = 1920 * 1080

/// 造一张纯色测试帧(sharp 自己生成,不依赖任何素材文件)
async function frame(width: number, height: number, color: string): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: color } })
    .jpeg()
    .toBuffer()
}

describe("formatStamp", () => {
  it("整秒不带小数点,半秒保留一位", () => {
    expect(formatStamp(0.5)).toBe("0.5s")
    expect(formatStamp(1)).toBe("1s")
    expect(formatStamp(2.0)).toBe("2s")
    expect(formatStamp(11.5)).toBe("11.5s")
  })
})

describe("gridFor", () => {
  it("16 帧正好 4×4(用户预期的形状)", () => {
    expect(gridFor(16)).toEqual({ cols: 4, rows: 4 })
  })

  it("非平方数末行留空,不改列数", () => {
    expect(gridFor(9)).toEqual({ cols: 3, rows: 3 })
    expect(gridFor(8)).toEqual({ cols: 3, rows: 3 })
    expect(gridFor(1)).toEqual({ cols: 1, rows: 1 })
    expect(gridFor(25)).toEqual({ cols: 5, rows: 5 })
  })
})

describe("sheetLayout", () => {
  it("横屏源 16 帧 → 1920×1080(每格 480×270,零留白)", () => {
    const layout = sheetLayout(16, 1280, 720)
    expect(layout).toMatchObject({ cols: 4, rows: 4, cellWidth: 480, cellHeight: 270 })
    expect(layout.width).toBe(1920)
    expect(layout.height).toBe(1080)
  })

  it("竖屏源 16 帧 → 1080×1920:比例跟随源,否则两边留白会吃掉 2/3 有效像素", () => {
    const layout = sheetLayout(16, 720, 1280)
    expect(layout).toMatchObject({ cols: 4, rows: 4, cellWidth: 270, cellHeight: 480 })
    expect(layout.width).toBe(1080)
    expect(layout.height).toBe(1920)
  })

  it("格子越少每格越大,总像素始终贴着预算(不超过 +2%)", () => {
    for (const count of [1, 4, 9, 16, 25]) {
      const layout = sheetLayout(count, 1280, 720)
      expect(layout.width * layout.height).toBeLessThan(BUDGET * 1.02)
      expect(layout.width * layout.height).toBeGreaterThan(BUDGET * 0.95)
    }
    expect(sheetLayout(4, 1280, 720).cellWidth).toBeGreaterThan(sheetLayout(16, 1280, 720).cellWidth)
  })

  it("边长取偶数(编码器友好)", () => {
    for (const count of [2, 3, 7, 13]) {
      const layout = sheetLayout(count, 1080, 1920)
      expect(layout.cellWidth % 2).toBe(0)
      expect(layout.cellHeight % 2).toBe(0)
    }
  })
})

describe("composeContactSheet", () => {
  it("拼出的图尺寸与布局一致,格子按时间升序标注", async () => {
    const frames = await Promise.all(
      ["#f00", "#0f0", "#00f", "#ff0"].map(async (color, i) => ({
        buffer: await frame(640, 360, color),
        timestampSec: i + 0.5,
      })),
    )
    const sheet = await composeContactSheet(frames)
    const layout = sheetLayout(4, 640, 360)

    expect(sheet).toMatchObject({ cols: layout.cols, rows: layout.rows })
    expect(sheet.cells.map((c) => c.label)).toEqual(["0.5s", "1.5s", "2.5s", "3.5s"])

    const meta = await sharp(sheet.buffer).metadata()
    expect(meta.width).toBe(layout.width)
    expect(meta.height).toBe(layout.height)
    expect(meta.format).toBe("jpeg")
  })

  it("关掉时间戳也能拼(拼出的图与开时间戳的不同,证明标签真画上去了)", async () => {
    const frames = [{ buffer: await frame(640, 360, "#333"), timestampSec: 1 }]
    const stamped = await composeContactSheet(frames, { stamp: true })
    const bare = await composeContactSheet(frames, { stamp: false })
    expect(stamped.buffer.equals(bare.buffer)).toBe(false)
  })

  it("竖屏帧不被裁切:整帧按 contain 缩放进格子", async () => {
    const frames = await Promise.all(
      [0, 1, 2, 3].map(async (i) => ({ buffer: await frame(540, 960, "#123"), timestampSec: i })),
    )
    const sheet = await composeContactSheet(frames)
    const meta = await sharp(sheet.buffer).metadata()
    expect(meta.width).toBe(sheet.width)
    expect(meta.height).toBe(sheet.height)
    // 竖屏源 → 整张图也是竖的
    expect(sheet.height).toBeGreaterThan(sheet.width)
  })

  it("没有帧就报错,不返回一张空图", async () => {
    await expect(composeContactSheet([])).rejects.toThrow("没有可拼接的帧")
  })
})
