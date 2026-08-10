"use client"

// 充值页(demo)。原来这里是「用量总览 / 按模型 / 交易记录」三个 tab,全部下掉了——
// 那些图表是 mock 编的,而供应商的 /v1/credits 只给「已用 / 剩余」两个总数,
// **拿不到分模型明细**,画 13 个模型的堆叠柱状图属于永远兑现不了的承诺。
// 用量明细以后要做的话,只能是「按天快照 /v1/credits」得出的单条曲线(每日 apikey 消耗量)。
//
// ⚠️ 支付通道尚未接入。点「确认支付」不会发生任何扣款,也不会生成订单——
// 页面会明确说明还缺什么,而不是假装支付成功。套餐与汇率都是待定的占位值。

import { useState } from "react"
import Link from "next/link"
import { AlertCircle, ArrowRight, Check, Loader2, Receipt, Sparkles, Wallet } from "lucide-react"
import { RECHARGE_PACKAGES } from "@/lib/mock/app-data"
import { CreditLedger } from "@/components/app/credit-ledger"
import {
  bindingSide,
  fmtCredits,
  keyUsedPercent,
  spendableCredits,
  usedCredits,
  useCredits,
} from "@/components/app/use-credits"
import { cn } from "@/lib/utils"

const PAY_METHODS = [
  { key: "wechat", label: "微信支付", hint: "扫码支付" },
  { key: "alipay", label: "支付宝", hint: "扫码或账户余额" },
] as const

/// 自定义金额的边界(占位值,等定价确定后再调)
const CUSTOM_MIN = 10
const CUSTOM_MAX = 50000

export default function BillingPage() {
  const { state, reload } = useCredits()
  const [picked, setPicked] = useState(1)
  const [custom, setCustom] = useState("")
  const [method, setMethod] = useState<string>(PAY_METHODS[0].key)
  const [submitting, setSubmitting] = useState(false)
  const [notice, setNotice] = useState(false)

  const customYuan = Number(custom)
  const useCustom = custom.trim() !== "" && Number.isFinite(customYuan)
  const pkg = RECHARGE_PACKAGES[picked]
  // 自定义金额按基础套餐的汇率折算(基础档不含赠送,是最干净的换算基准)
  const baseRate = RECHARGE_PACKAGES[0].credits / RECHARGE_PACKAGES[0].price
  const order = useCustom
    ? { price: customYuan, credits: Math.round(customYuan * baseRate), bonus: 0 }
    : { price: pkg.price, credits: pkg.credits, bonus: pkg.bonus }
  const total = order.credits + order.bonus
  const customInvalid = useCustom && (customYuan < CUSTOM_MIN || customYuan > CUSTOM_MAX)

  async function submit() {
    if (customInvalid) return
    setSubmitting(true)
    // 没有真实支付通道,不要用一个假的 loading 骗人:短暂等待后如实说明状态
    await new Promise((r) => setTimeout(r, 400))
    setSubmitting(false)
    setNotice(true)
  }

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-6">
        <h2 className="font-heading text-3xl font-semibold tracking-tight text-ink">充值</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          调用 AI 会消耗积分。这里查看余额并充值——余额是实时向 AI 服务商查询的。
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          {/* 当前余额:真数据 */}
          <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-center gap-2 text-muted-foreground">
              <Wallet className="h-4 w-4" />
              <span className="text-sm">当前可用额度</span>
            </div>
            {state.kind === "loading" ? (
              <div className="mt-3 h-9 w-40 animate-pulse rounded bg-muted" />
            ) : state.kind === "unconfigured" ? (
              <>
                <p className="mt-3 text-lg text-ink">还没填 API Key</p>
                <Link href="/settings" className="mt-1 inline-flex items-center gap-1 text-sm text-vermilion">
                  去「设置 → AI 服务」填写
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </>
            ) : state.kind === "error" ? (
              <>
                <p className="mt-3 text-lg text-destructive">{state.message}</p>
                <button onClick={reload} className="mt-1 text-sm text-vermilion">
                  重试
                </button>
              </>
            ) : state.kind === "platform" ? (
              // 走平台密钥:这是**我们的积分**,和下面那一支(供应商额度)是两种钱
              <>
                <p className="mt-3 font-heading text-4xl font-semibold tracking-tight text-ink tabular-nums">
                  {state.balance.toLocaleString("zh-CN")}
                </p>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  积分 · 约 ¥{(state.balance * 0.01).toFixed(2)}(1 积分 = ¥0.01)
                </p>
              </>
            ) : (
              <>
                <p className="mt-3 font-heading text-4xl font-semibold tracking-tight text-ink tabular-nums">
                  {fmtCredits(spendableCredits(state.credits))}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  你用的是自己的 API Key,消耗的是自己账户的额度,不扣平台积分
                </p>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  {/* 「已用」是 apikey 维度(这把密钥的消耗),不是账号历史累计 */}
                  本密钥已用 {fmtCredits(usedCredits(state.credits))}
                  {keyUsedPercent(state.credits) !== null && ` (${keyUsedPercent(state.credits)}%)`}
                  {state.credits.token.unlimited && " · 不限额"}
                  {bindingSide(state.credits) === "account" &&
                    !state.credits.token.unlimited &&
                    " · 可用额度受账户余额限制"}
                </p>
              </>
            )}
          </section>

          {/* 流水:真数据。积分是我们自己记的账,所以这里分得出模型和项目 */}
          <CreditLedger />

          {/* 套餐 */}
          <section>
            <h3 className="mb-3 font-heading text-lg font-semibold tracking-tight text-ink">选择套餐</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {RECHARGE_PACKAGES.map((p, i) => {
                const active = !useCustom && picked === i
                return (
                  <button
                    key={p.credits}
                    onClick={() => {
                      setPicked(i)
                      setCustom("")
                      setNotice(false)
                    }}
                    className={cn(
                      "relative rounded-xl border bg-card p-4 text-left shadow-sm transition-colors",
                      active ? "border-vermilion ring-1 ring-vermilion/20" : "border-border hover:border-foreground/20",
                    )}
                  >
                    {p.popular && (
                      <span className="absolute right-3 top-3 rounded-full bg-vermilion/10 px-2 py-0.5 text-[10px] font-medium text-vermilion">
                        推荐
                      </span>
                    )}
                    <p className="font-heading text-2xl font-semibold text-ink tabular-nums">
                      {p.credits.toLocaleString()}
                      <span className="ml-1 text-sm font-normal text-muted-foreground">积分</span>
                    </p>
                    {p.bonus > 0 && (
                      <p className="mt-0.5 text-xs text-sage">额外赠送 {p.bonus.toLocaleString()}</p>
                    )}
                    <p className="mt-2 text-sm text-ink">¥{p.price.toLocaleString()}</p>
                    {active && (
                      <span className="absolute bottom-3 right-3 flex h-5 w-5 items-center justify-center rounded-full bg-vermilion text-paper">
                        <Check className="h-3 w-3" />
                      </span>
                    )}
                  </button>
                )
              })}
            </div>

            {/* 自定义金额 */}
            <div className="mt-3 rounded-xl border border-border bg-card p-4 shadow-sm">
              <label htmlFor="custom" className="text-sm text-ink">
                自定义金额
              </label>
              <div className="mt-2 flex items-center gap-2">
                <span className="text-sm text-muted-foreground">¥</span>
                <input
                  id="custom"
                  type="number"
                  inputMode="numeric"
                  min={CUSTOM_MIN}
                  max={CUSTOM_MAX}
                  value={custom}
                  onChange={(e) => {
                    setCustom(e.target.value)
                    setNotice(false)
                  }}
                  placeholder={`${CUSTOM_MIN} ~ ${CUSTOM_MAX}`}
                  className="w-40 rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-ink outline-none focus:border-foreground"
                />
                {useCustom && !customInvalid && (
                  <span className="text-xs text-muted-foreground">
                    ≈ {order.credits.toLocaleString()} 积分
                  </span>
                )}
              </div>
              {customInvalid && (
                <p className="mt-1.5 text-xs text-destructive">
                  金额需在 ¥{CUSTOM_MIN} ~ ¥{CUSTOM_MAX.toLocaleString()} 之间
                </p>
              )}
            </div>
          </section>

          {/* 支付方式 */}
          <section>
            <h3 className="mb-3 font-heading text-lg font-semibold tracking-tight text-ink">支付方式</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {PAY_METHODS.map((m) => (
                <button
                  key={m.key}
                  onClick={() => {
                    setMethod(m.key)
                    setNotice(false)
                  }}
                  className={cn(
                    "flex items-center justify-between rounded-xl border bg-card p-4 text-left shadow-sm transition-colors",
                    method === m.key
                      ? "border-vermilion ring-1 ring-vermilion/20"
                      : "border-border hover:border-foreground/20",
                  )}
                >
                  <span>
                    <span className="block text-sm text-ink">{m.label}</span>
                    <span className="block text-xs text-muted-foreground">{m.hint}</span>
                  </span>
                  {method === m.key && (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-vermilion text-paper">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </button>
              ))}
            </div>
          </section>

          {/* 充值记录:没有订单表,如实空态 */}
          <section>
            <h3 className="mb-3 font-heading text-lg font-semibold tracking-tight text-ink">充值记录</h3>
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-border bg-card px-6 py-10 text-center shadow-sm">
              <Receipt className="h-5 w-5 text-muted-foreground" />
              <p className="text-sm text-ink">暂无充值记录</p>
              <p className="text-xs text-muted-foreground">支付通道接入后,这里会显示订单与发票</p>
            </div>
          </section>
        </div>

        {/* 订单摘要 */}
        <aside className="lg:sticky lg:top-6 lg:self-start">
          <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <h3 className="font-heading text-base font-semibold tracking-tight text-ink">订单</h3>
            <dl className="mt-4 space-y-2 text-sm">
              <Row label="积分" value={order.credits.toLocaleString()} />
              {order.bonus > 0 && <Row label="赠送" value={`+${order.bonus.toLocaleString()}`} accent />}
              <div className="border-t border-border pt-2">
                <Row label="到账合计" value={`${total.toLocaleString()} 积分`} strong />
              </div>
              <Row label="应付" value={`¥${order.price.toLocaleString()}`} strong />
            </dl>

            <button
              onClick={() => void submit()}
              disabled={submitting || customInvalid || order.price <= 0}
              className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-full bg-ink px-4 py-2.5 text-sm font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-40"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              确认支付
            </button>

            {/* 如实说明:没有真实支付,不假装成功 */}
            {notice && (
              <div className="mt-3 rounded-lg border border-vermilion/30 bg-vermilion/5 p-3">
                <p className="flex items-center gap-1.5 text-xs font-medium text-vermilion">
                  <AlertCircle className="h-3.5 w-3.5" />
                  支付通道尚未接入
                </p>
                <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                  这是页面 demo:没有发生扣款,也没有生成订单。要真正跑通还需要
                  {PAY_METHODS.find((m) => m.key === method)?.label}商户号、支付回调地址,
                  以及一张订单表来记录充值与到账。
                </p>
              </div>
            )}

            <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
              套餐与汇率是待定的占位值。积分由 AI 服务商结算,余额实时查询。
            </p>
          </div>
        </aside>
      </div>
    </div>
  )
}

function Row({
  label,
  value,
  strong,
  accent,
}: {
  label: string
  value: string
  strong?: boolean
  accent?: boolean
}) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "tabular-nums",
          strong ? "font-medium text-ink" : accent ? "text-sage" : "text-ink",
        )}
      >
        {value}
      </dd>
    </div>
  )
}
