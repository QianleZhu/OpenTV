// 产品卡层：logo 露出 / 参数卡 / 卖点，剪辑师式叠加。用 spring 做滑入 + 淡出。
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion"
import type { ProductCard as ProductCardData } from "../schema"

const CJK_STACK =
  '"PingFang SC", "Noto Sans SC", "Microsoft YaHei", "Hiragino Sans GB", system-ui, sans-serif'

const JUSTIFY: Record<ProductCardData["position"], string> = {
  top: "flex-start",
  center: "center",
  bottom: "flex-end",
}

export function ProductCards({
  cards,
  accentColor,
}: {
  cards: ProductCardData[]
  accentColor: string
}) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()

  return (
    <>
      {cards.map((card, i) => {
        const local = frame - card.fromFrame
        if (local < 0 || local >= card.durationInFrames) return null

        // 滑入：spring 驱动；末尾 10 帧淡出
        const enter = spring({ frame: local, fps, config: { damping: 200 } })
        const translateY = interpolate(enter, [0, 1], [40, 0])
        const opacityIn = interpolate(enter, [0, 1], [0, 1])
        const opacityOut = interpolate(
          local,
          [card.durationInFrames - 10, card.durationInFrames],
          [1, 0],
          { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
        )
        const opacity = Math.min(opacityIn, opacityOut)

        return (
          <AbsoluteFill
            key={i}
            style={{
              justifyContent: JUSTIFY[card.position],
              alignItems: "center",
              padding: "10% 6%",
            }}
          >
            <div
              style={{
                transform: `translateY(${translateY}px)`,
                opacity,
                fontFamily: CJK_STACK,
                background: "rgba(20,20,22,0.72)",
                backdropFilter: "blur(8px)",
                borderLeft: `4px solid ${accentColor}`,
                borderRadius: 14,
                padding: "20px 28px",
                color: "#ffffff",
                boxShadow: "0 8px 32px rgba(0,0,0,0.4)",
                maxWidth: "80%",
              }}
            >
              <div style={{ fontSize: 46, fontWeight: 800, lineHeight: 1.2 }}>
                {card.title}
              </div>
              {card.subtitle ? (
                <div
                  style={{
                    fontSize: 30,
                    fontWeight: 500,
                    marginTop: 8,
                    color: "rgba(255,255,255,0.8)",
                  }}
                >
                  {card.subtitle}
                </div>
              ) : null}
            </div>
          </AbsoluteFill>
        )
      })}
    </>
  )
}
