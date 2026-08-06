// 抽帧宫格图(contact sheet):把 N 张帧图缩小拼成一张。服务端专用(sharp)。
//
// 为什么要拼成一张,而不是传 N 张图:Seedance 的图片输入上限是 9 张。16 帧当 16 张传
// 直接爆上限;拼成一张只占 1 个槽位——这是让「整段节奏」进得去模型的唯一办法。
//
// 为什么整张图的比例要跟随源视频,而不是写死 1920×1080:穿搭视频多是竖屏 9:16。
// 16 帧 4×4 塞进 1920×1080,每格 480×270,竖屏帧缩进去只有 152×270,两边大片留白,
// 有效像素只剩三分之一,衣服细节看不清。改成「总像素预算固定、整体比例跟随源」后,
// 横屏得到 1920×1080、竖屏得到 1080×1920,两种都零留白。
//
// 为什么烙时间戳:不烙的话模型不知道时间轴方向,顺序信息全丢,宫格图就退化成一堆
// 无序参考图。(线上字体没问题:runner 镜像装了 fonts-liberation + fonts-noto-cjk。)

import sharp from "sharp"

/// 总像素预算 ≈ 1920×1080。整张图按这个量分配,格子数越少每格越大。
const PIXEL_BUDGET = 1920 * 1080

export type SheetFrame = { buffer: Buffer; timestampSec: number }

export type ContactSheetCell = { timestampSec: number; label: string }

export type ContactSheet = {
  buffer: Buffer
  cols: number
  rows: number
  width: number
  height: number
  cells: ContactSheetCell[]
}

/// 秒 → 格子上烙的短标签:整数不带小数点(1s),半秒保留一位(0.5s)
export function formatStamp(sec: number): string {
  const rounded = Math.round(sec * 10) / 10
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}s`
}

/// 网格:列数取 ⌈√N⌉——16 帧正好 4×4,符合直觉且可预期(末行不满就留空)
export function gridFor(count: number): { cols: number; rows: number } {
  const cols = Math.max(1, Math.ceil(Math.sqrt(count)))
  return { cols, rows: Math.ceil(count / cols) }
}

/// 在给定像素预算下,按源帧比例算出每格与整张图的尺寸(格子边长取偶数,编码器友好)
export function sheetLayout(
  count: number,
  frameWidth: number,
  frameHeight: number,
  pixelBudget = PIXEL_BUDGET,
): { cols: number; rows: number; cellWidth: number; cellHeight: number; width: number; height: number } {
  const { cols, rows } = gridFor(count)
  const frameAspect = frameWidth / frameHeight
  // 整张图的比例 = 网格形状 × 单帧比例;在预算内解出宽高
  const sheetAspect = (cols / rows) * frameAspect
  const rawWidth = Math.sqrt(pixelBudget * sheetAspect)
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)
  const cellWidth = even(rawWidth / cols)
  const cellHeight = even(cellWidth / frameAspect)
  return { cols, rows, cellWidth, cellHeight, width: cellWidth * cols, height: cellHeight * rows }
}

/// 时间戳图层:整张图一次性叠一个 SVG(每格一个左上角标签),比逐格 composite 省
function stampSvg(
  cells: ContactSheetCell[],
  layout: { cols: number; cellWidth: number; cellHeight: number; width: number; height: number },
): Buffer {
  const fontSize = Math.max(11, Math.round(layout.cellHeight * 0.07))
  const padding = Math.round(fontSize * 0.4)
  const labels = cells
    .map((cell, i) => {
      const x = (i % layout.cols) * layout.cellWidth + padding
      const y = Math.floor(i / layout.cols) * layout.cellHeight + padding
      const boxWidth = Math.round(fontSize * (0.62 * cell.label.length + 0.8))
      const boxHeight = Math.round(fontSize * 1.5)
      return [
        `<rect x="${x}" y="${y}" width="${boxWidth}" height="${boxHeight}" rx="${Math.round(fontSize * 0.3)}" fill="black" fill-opacity="0.62"/>`,
        `<text x="${x + boxWidth / 2}" y="${y + boxHeight / 2}" font-family="Liberation Sans, DejaVu Sans, Arial, sans-serif" font-size="${fontSize}" fill="white" text-anchor="middle" dominant-baseline="central">${cell.label}</text>`,
      ].join("")
    })
    .join("")
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}">${labels}</svg>`,
  )
}

/// N 张帧图 → 一张宫格图(JPEG)。frames 需按时间升序。
export async function composeContactSheet(
  frames: SheetFrame[],
  options: { stamp?: boolean; pixelBudget?: number } = {},
): Promise<ContactSheet> {
  if (frames.length === 0) throw new Error("没有可拼接的帧")
  const probe = await sharp(frames[0].buffer).metadata()
  if (!probe.width || !probe.height) throw new Error("无法读取帧尺寸")

  const layout = sheetLayout(frames.length, probe.width, probe.height, options.pixelBudget)
  const cells: ContactSheetCell[] = frames.map((f) => ({
    timestampSec: f.timestampSec,
    label: formatStamp(f.timestampSec),
  }))

  // contain 而不是 cover:宁可留边也不裁掉画面——裁掉的可能正是衣服或人物
  const tiles = await Promise.all(
    frames.map(async (f, i) => ({
      input: await sharp(f.buffer)
        .resize(layout.cellWidth, layout.cellHeight, { fit: "contain", background: "#000" })
        .toBuffer(),
      left: (i % layout.cols) * layout.cellWidth,
      top: Math.floor(i / layout.cols) * layout.cellHeight,
    })),
  )
  if (options.stamp !== false) {
    tiles.push({ input: stampSvg(cells, layout), left: 0, top: 0 })
  }

  const buffer = await sharp({
    create: {
      width: layout.width,
      height: layout.height,
      channels: 3,
      background: "#000",
    },
  })
    .composite(tiles)
    .jpeg({ quality: 88 })
    .toBuffer()

  return {
    buffer,
    cols: layout.cols,
    rows: layout.rows,
    width: layout.width,
    height: layout.height,
    cells,
  }
}
