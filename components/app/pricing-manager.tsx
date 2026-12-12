"use client"

// 改价管理页。
//
// 布局的立场:**先给「这么定价意味着多少钱」的实感,再给输入框**。
// 上游单价是美元/秒、美元/张,人脑换算不出来;所以每一行右边直接显示
// 「15 秒要多少积分 ≈ 多少钱」——改了单价当场看到售价变化,不用点保存再去别处验算。
//
// 未核实的单价(registry 里 verified: false)显式标出来。定价页只给了视频那几档,
// 图片和部分模型是估的 —— 装作都核实过,比标出来危险得多。

import { useState } from "react"
import { AlertTriangle, Check, Loader2, RotateCcw } from "lucide-react"
import { modelLabel } from "@/lib/ai/model-registry"
import { applyOverrides, defaultResolvedPricing, quoteImage, quoteVideo } from "@/lib/pricing/quote"

type Field = {
  key: string
  label: string
  defaultValue: number
  value: number
  overridden: boolean
  updatedAt: string | null
}
type ModelRow = {
  modelId: string
  kind: string
  verified: boolean
  note: string | null
  fields: Field[]
}
type Initial = { globals: (Field & { label: string })[]; models: ModelRow[] }

const KIND_LABEL: Record<string, string> = { video: "视频", image: "图片", chat: "文本" }

export function PricingManager({ initial }: { initial: Initial }) {
  const [globals, setGlobals] = useState(initial.globals)
  const [models, setModels] = useState(initial.models)
  const [saving, setSaving] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  /// 当前所有生效值组成的覆盖表 —— 右侧「实感」那一列拿它现算,所见即改完之后的样子
  const overrides: Record<string, number> = {}
  for (const g of globals) overrides[g.key] = g.value
  for (const m of models) for (const f of m.fields) overrides[f.key] = f.value
  const table = applyOverrides(defaultResolvedPricing(), overrides)

  async function save(key: string, value: number | null) {
    setSaving(key)
    setError(null)
    try {
      const res = await fetch("/api/pricing", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key, value }),
      })
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string })?.error ?? "保存失败")
      setSaved(key)
      setTimeout(() => setSaved((k) => (k === key ? null : k)), 1500)
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败")
    } finally {
      setSaving(null)
    }
  }

  const patchField = (key: string, value: number) => {
    setGlobals((gs) => gs.map((g) => (g.key === key ? { ...g, value, overridden: true } : g)))
    setModels((ms) =>
      ms.map((m) => ({
        ...m,
        fields: m.fields.map((f) => (f.key === key ? { ...f, value, overridden: true } : f)),
      })),
    )
  }

  const resetField = (key: string) => {
    setGlobals((gs) => gs.map((g) => (g.key === key ? { ...g, value: g.defaultValue, overridden: false } : g)))
    setModels((ms) =>
      ms.map((m) => ({
        ...m,
        fields: m.fields.map((f) => (f.key === key ? { ...f, value: f.defaultValue, overridden: false } : f)),
      })),
    )
    void save(key, null)
  }

  /// 每一档旁边的「实感」:视频按 15 秒、图片按 1 张。
  /// 单价是美元/秒、美元/张,人脑换算不出来 —— 改了单价要**当场**看到售价。
  /// 档位从 key 的尾巴上取(model.<id>.usdPerSecond.<档位>)
  function feelFor(m: ModelRow, f: Field): string | null {
    const tier = f.key.split(".").pop()
    if (m.kind === "video") {
      const hasVideoRef = f.key.includes(".usdPerSecondWithVideoRef.")
      const q = quoteVideo(table, {
        modelId: m.modelId, durationSec: 15, quality: tier, refVideoSeconds: hasVideoRef ? 15 : undefined,
      })
      const sample = hasVideoRef ? "输出 15 秒 + 参考 15 秒" : "15 秒"
      return q ? `${sample} = ${q.credits.toLocaleString("zh-CN")} 积分 ≈ ¥${(q.credits * 0.01).toFixed(2)}` : null
    }
    if (m.kind === "image" && tier !== "usdPerRefImage") {
      const q = quoteImage(table, { modelId: m.modelId, tier })
      return q ? `每张 = ${q.credits.toLocaleString("zh-CN")} 积分 ≈ ¥${(q.credits * 0.01).toFixed(2)}` : null
    }
    return null
  }

  const fieldRow = (f: Field, suffix?: string) => (
    <div key={f.key} className="flex items-center gap-2">
      <label htmlFor={f.key} className="w-44 shrink-0 text-xs text-muted-foreground">
        {f.label}
      </label>
      <input
        id={f.key}
        type="number"
        step="any"
        min={0}
        value={f.value}
        onChange={(e) => patchField(f.key, Number(e.target.value))}
        onBlur={() => void save(f.key, f.value)}
        className="w-32 rounded-lg border border-border bg-background px-2.5 py-1 text-sm tabular-nums text-ink outline-none focus:border-foreground"
      />
      {suffix && <span className="text-xs tabular-nums text-muted-foreground">{suffix}</span>}
      {saving === f.key && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
      {saved === f.key && <Check className="h-3.5 w-3.5 text-sage" />}
      {f.overridden && (
        <button
          onClick={() => resetField(f.key)}
          title={`恢复默认值 ${f.defaultValue}`}
          className="flex items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-ink"
        >
          <RotateCcw className="h-3 w-3" />
          恢复默认
        </button>
      )}
    </div>
  )

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-6">
        <h2 className="font-heading text-3xl font-semibold tracking-tight text-ink">积分定价</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          代码里是默认值,这里改的是线上覆盖 —— 保存后**立即生效**,不用部署。1 积分 = ¥0.01。
        </p>
      </div>

      {error && (
        <p className="mb-4 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>
      )}

      <GrantPanel />

      <section className="mb-6 rounded-xl border border-border bg-card p-5 shadow-sm">
        <h3 className="mb-1 font-heading text-lg font-semibold tracking-tight text-ink">全局</h3>
        <p className="mb-3 text-xs text-muted-foreground">
          倍率 = 售价 ÷ 上游成本。里面不只是利润:失败重试(上游按次收)、OSS 转存与存储、
          轮询与渲染都摊在这儿。汇率往保守了设 —— 反向跑动会直接吃掉毛利。
        </p>
        <div className="space-y-2">{globals.map((g) => fieldRow(g))}</div>
      </section>

      {["video", "image", "chat"].map((kind) => {
        const rows = models.filter((m) => m.kind === kind)
        if (rows.length === 0) return null
        return (
          <section key={kind} className="mb-6 rounded-xl border border-border bg-card p-5 shadow-sm">
            <h3 className="mb-3 font-heading text-lg font-semibold tracking-tight text-ink">
              {KIND_LABEL[kind]}模型
            </h3>
            <div className="space-y-5">
              {rows.map((m) => (
                <div key={m.modelId} className="border-l-2 border-border pl-4">
                  <div className="mb-1.5 flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-ink">{modelLabel(m.modelId)}</span>
                    <code className="rounded bg-accent px-1.5 py-0.5 text-[11px] text-muted-foreground">
                      {m.modelId}
                    </code>
                    {!m.verified && (
                      <span
                        title="这个单价是估的,还没在费率卡上核对过"
                        className="inline-flex items-center gap-1 rounded-md bg-destructive/10 px-1.5 py-0.5 text-[11px] text-destructive"
                      >
                        <AlertTriangle className="h-3 w-3" />
                        单价未核实
                      </span>
                    )}
                  </div>
                  {m.note && <p className="mb-2 text-[11px] text-muted-foreground">{m.note}</p>}
                  <div className="space-y-2">
                    {m.fields.map((f) => fieldRow(f, feelFor(m, f) ?? undefined))}
                  </div>
                  {m.kind === "chat" && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      {table.markup.text <= 0
                        ? "文本不计费(倍率为 0)—— 这里的单价只用于内部成本核算"
                        : "按 token 计费"}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

/// 手动发放积分。支付通道接进来之前,这是积分进账的唯一入口 ——
/// 没有它,走平台密钥的人余额永远是 0,一次都生成不了。
function GrantPanel() {
  const [email, setEmail] = useState("")
  const [amount, setAmount] = useState("10000")
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const res = await fetch("/api/credits/grant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim(), amount: Number(amount) }),
      })
      const body = (await res.json().catch(() => null)) as
        | { error?: string; email?: string; balance?: number }
        | null
      if (!res.ok) throw new Error(body?.error ?? "发放失败")
      setResult(`已发放给 ${body?.email},当前余额 ${body?.balance?.toLocaleString("zh-CN")} 积分`)
      setEmail("")
    } catch (e) {
      setError(e instanceof Error ? e.message : "发放失败")
    } finally {
      setBusy(false)
    }
  }

  const amountNum = Number(amount)
  const valid = email.trim() !== "" && Number.isInteger(amountNum) && amountNum > 0

  return (
    <section className="mb-6 rounded-xl border border-border bg-card p-5 shadow-sm">
      <h3 className="mb-1 font-heading text-lg font-semibold tracking-tight text-ink">发放积分</h3>
      <p className="mb-3 text-xs text-muted-foreground">
        支付通道还没接,积分只能在这里手动发。**发出去就是真能花的钱**,填之前看清邮箱。
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="对方的登录邮箱"
          className="w-64 rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm text-ink outline-none focus:border-foreground"
        />
        <input
          type="number"
          min={1}
          step={1}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="w-32 rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm tabular-nums text-ink outline-none focus:border-foreground"
        />
        <span className="text-xs text-muted-foreground">
          积分{Number.isFinite(amountNum) && amountNum > 0 && ` ≈ ¥${(amountNum * 0.01).toFixed(2)}`}
        </span>
        <button
          onClick={() => void submit()}
          disabled={!valid || busy}
          className="flex items-center gap-1.5 rounded-lg bg-ink px-3 py-1.5 text-sm font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-40"
        >
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          发放
        </button>
      </div>
      {result && <p className="mt-2 text-xs text-sage">{result}</p>}
      {error && <p className="mt-2 text-xs text-destructive">{error}</p>}
    </section>
  )
}
