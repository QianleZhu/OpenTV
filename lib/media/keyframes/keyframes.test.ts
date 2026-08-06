// 关键帧抽取——算法层单测(纯函数 + sharp 合成图,不触 ffmpeg/网络)

import { describe, expect, it } from "vitest"
import sharp from "sharp"
import { dHash, hamming, sharpness } from "./hash"
import { farthestPointSampling, filterBlurry } from "./sampling"

/// 合成测试图:纯色 / 左右分色(构图明显不同 → 指纹距离大)
const solid = (r: number, g: number, b: number) =>
  sharp({ create: { width: 64, height: 64, channels: 3, background: { r, g, b } } }).jpeg().toBuffer()

const splitLR = (left: number, right: number) =>
  sharp({
    create: { width: 64, height: 64, channels: 3, background: { r: left, g: left, b: left } },
  })
    .composite([
      {
        input: { create: { width: 32, height: 64, channels: 3, background: { r: right, g: right, b: right } } },
        left: 32,
        top: 0,
      },
    ])
    .jpeg()
    .toBuffer()

const mk = (hash: Uint8Array, sharpnessVal = 100) => ({ hash, sharpness: sharpnessVal })
const bits = (...bytes: number[]) => new Uint8Array(bytes)

describe("hash:dHash / hamming / sharpness", () => {
  it("相同画面指纹距离 0;不同构图距离显著", async () => {
    const a = await dHash(await splitLR(20, 230))
    const a2 = await dHash(await splitLR(20, 230))
    const b = await dHash(await splitLR(230, 20)) // 左右反转:明暗关系相反
    expect(hamming(a, a2)).toBe(0)
    expect(hamming(a, b)).toBeGreaterThan(10)
  })

  it("锐度:有边缘的图 > 纯色图(运动模糊近似纯色的低响应)", async () => {
    const edge = await sharpness(await splitLR(0, 255))
    const flat = await sharpness(await solid(128, 128, 128))
    expect(edge).toBeGreaterThan(flat)
  })
})

describe("sampling:filterBlurry / farthestPointSampling", () => {
  it("糊帧过滤:低于中位数×ratio 的剔除,但保底数量", () => {
    const items = [mk(bits(0), 100), mk(bits(0), 100), mk(bits(0), 10), mk(bits(0), 100)]
    expect(filterBlurry(items, 2)).toEqual([0, 1, 3])
    // 全糊(锐度同样低)时不至于剔空:按锐度排序保底
    const allBlur = [mk(bits(0), 1), mk(bits(0), 2), mk(bits(0), 3)]
    expect(filterBlurry(allBlur, 2).length).toBeGreaterThanOrEqual(2)
  })

  it("最远点采样:优先挑与已选差异最大的帧;首帧必选;按时间序返回", () => {
    // 指纹设计:0 号(首帧)与 3 号全反(距离 8),1/2 号与首帧接近
    const items = [mk(bits(0b00000000)), mk(bits(0b00000001)), mk(bits(0b00000011)), mk(bits(0b11111111))]
    expect(farthestPointSampling(items, [0, 1, 2, 3], 2)).toEqual([0, 3])
  })

  it("近重复早停:剩余候选与已选差异 < minHamming 时不硬凑数量", () => {
    const items = [mk(bits(0)), mk(bits(1)), mk(bits(2))] // 彼此距离 1~2
    const picked = farthestPointSampling(items, [0, 1, 2], 3, 5)
    expect(picked).toEqual([0]) // 只有首帧,不凑
  })

  // 时间闸:视觉距离够、但时间上挨太近的连拍要被挡掉。
  // 起因是实测(16s 快剪穿搭视频,上限 25):选出的帧里出现 4.1s/4.4s/4.6s 三张几乎同一姿势,
  // 它们两两的汉明距离恰好都刚过阈值,于是全被收进来凑满了配额。
  it("最小时间间隔:同一瞬间的连拍只留一张,即使视觉距离够大", () => {
    const at = (t: number, hash: Uint8Array) => ({ hash, sharpness: 100, timestampSec: t })
    const items = [
      at(0.0, bits(0b00000000)),
      at(0.2, bits(0b11111111)), // 与首帧距离 8(够大),但只隔 0.2s
      at(0.3, bits(0b00001111)),
      at(5.0, bits(0b11110000)), // 时间上远,应当入选
    ]
    expect(farthestPointSampling(items, [0, 1, 2, 3], 4, 0, 0.5)).toEqual([0, 3])
    // 不开时间闸时,那两张连拍照旧会进来(对照组,证明是闸在起作用)
    expect(farthestPointSampling(items, [0, 1, 2, 3], 4, 0, 0).length).toBe(4)
  })

  it("时间闸不是「见近就停」:挡掉近的之后,后面远的仍要继续挑", () => {
    const at = (t: number, hash: Uint8Array) => ({ hash, sharpness: 100, timestampSec: t })
    const items = [
      at(0.0, bits(0b00000000)),
      at(0.1, bits(0b11111111)), // 最远但太近 → 出局
      at(3.0, bits(0b00111100)),
      at(6.0, bits(0b11000011)),
    ]
    // 若实现写成 break,结果会只剩 [0];正确实现应当跳过 1 号继续挑 2/3 号
    expect(farthestPointSampling(items, [0, 1, 2, 3], 4, 0, 1)).toEqual([0, 2, 3])
  })

  it("没有时间戳的候选不受时间闸影响(老调用方不传 timestampSec)", () => {
    const items = [mk(bits(0b00000000)), mk(bits(0b11111111)), mk(bits(0b00001111))]
    expect(farthestPointSampling(items, [0, 1, 2], 3, 0, 5).length).toBe(3)
  })
})
