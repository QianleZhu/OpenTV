// 关键帧抽取(基础设施)—— 感知指纹与画质度量(sharp 实现)。
// dHash(差值哈希):把图缩成 9×8 灰度,横向相邻像素比大小得 64 bit——
//   对缩放/编码噪声鲁棒,两图的视觉差异 ≈ 指纹的汉明距离(0~64)。
// 锐度(拉普拉斯方差):对灰度图做拉普拉斯卷积后取方差,运动模糊帧方差显著更低。

import sharp from "sharp"

/// 9×8 → 64 bit dHash(8 字节)
export async function dHash(image: Buffer): Promise<Uint8Array> {
  const raw = await sharp(image)
    .grayscale()
    .resize(9, 8, { fit: "fill" }) // fill:不留边,严格 9×8 网格
    .raw()
    .toBuffer()
  const bits = new Uint8Array(8)
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      // 每行 9 像素,比较相邻两像素 → 8 bit/行
      if (raw[row * 9 + col] > raw[row * 9 + col + 1]) {
        bits[row] |= 1 << col
      }
    }
  }
  return bits
}

/// 汉明距离:两指纹不同 bit 的个数(0 = 视觉相同,>10 = 明显不同画面)
export function hamming(a: Uint8Array, b: Uint8Array): number {
  let dist = 0
  for (let i = 0; i < a.length; i++) {
    let x = a[i] ^ b[i]
    while (x) {
      dist += x & 1
      x >>= 1
    }
  }
  return dist
}

/// 锐度:拉普拉斯卷积响应的方差(stdev²)。仅用于候选帧之间的相对比较,无绝对含义。
export async function sharpness(image: Buffer): Promise<number> {
  const { channels } = await sharp(image)
    .grayscale()
    .resize(160, undefined, { fit: "inside" }) // 小图足够;统一尺度便于比较
    .convolve({ width: 3, height: 3, kernel: [0, 1, 0, 1, -4, 1, 0, 1, 0] })
    .stats()
  const stdev = channels[0]?.stdev ?? 0
  return stdev * stdev
}
