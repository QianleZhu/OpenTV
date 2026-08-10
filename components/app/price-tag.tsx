"use client"

// 「这一下要花多少」的价格标签。贴在生成按钮上,**花之前就看见**。
//
// 三条规矩:
//  · 算不出价格就**什么都不显示**,绝不显示 0 —— 标 0 会被读成「免费」。
//  · 用自己密钥的人不显示积分(他烧的是自己账户的额度,我们不收积分)。
//  · 余额不够时把差额说出来(「还差 300」),而不是干巴巴一句「余额不足」。

import { creditsToCny, formatCredits, type Quote } from "@/lib/pricing/quote"
import { cn } from "@/lib/utils"

export function PriceTag({
  quote,
  balance,
  className,
}: {
  quote: Quote | null
  /// 当前积分余额。传 undefined = 不做余额判断(如用户走自己的密钥)
  balance?: number
  className?: string
}) {
  if (!quote || quote.credits <= 0) return null

  const short = balance !== undefined && balance < quote.credits
  return (
    <span
      title={short ? `本次需要 ${quote.credits} 积分,当前余额 ${balance}` : `约 ¥${creditsToCny(quote.credits)}`}
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums",
        short ? "bg-destructive/10 text-destructive" : "bg-accent text-muted-foreground",
        className,
      )}
    >
      {short
        ? `还差 ${formatCredits(quote.credits - balance)} 积分`
        : `${formatCredits(quote.credits)} 积分`}
    </span>
  )
}
