"use client"

// 管理页的「AI 服务」卡片:填**平台那一把** API Key。
//
// 2026-08-10 之前这张卡在用户设置页里,每人填自己的。改成全站一把之后它搬到了
// /admin/ai —— 配 key 是运维的事,不是创作者的事;而且用户花的是积分,
// 让他再配一把 key 就变成两套计费同时存在,谁也说不清。
//
// **永不回显明文**——输入框里默认显示的是服务端拼好的掩码(sk-xxxxxxxx + 尾 4 位),
// 管理员一动手才切成真正的输入。
//
// 用户可见的文案里不提供应商名字(那是我们的供货渠道)。
// 代码里照旧叫 evolink——provider 标识、适配器、注释都保留真名,那是给开发看的。

import { useCallback, useEffect, useState } from "react"
import { Check, Eye, EyeOff, Loader2, Trash2, TriangleAlert } from "lucide-react"
import { useToast } from "@/components/ui/toast"

type LegacyInfo = { available: boolean; email: string | null; hint: string }

type CredentialView = {
  configured: boolean
  /// 服务端拼好的掩码(sk-xxxxxxxx + 尾 4 位),直接展示,前端不做密钥格式判断
  apiKeyMasked: string
  baseUrl: string
  chatBaseUrl: string
  chatModel: string
  updatedAt: string | null
  /// 停用的个人密钥(provider_credential 里的旧数据),可一键搬成平台密钥
  legacy?: LegacyInfo
}

/// 成功/失败都交给 toast,这里只管按钮的忙碌态
type Status = { kind: "idle" } | { kind: "busy"; label: string }

type ProviderBalance = { accountRemaining: number; keyRemaining: number | null; checkedAt: string }

/// 管理平台共用的密钥，并查询已保存密钥在供应商处的实时额度。
export function PlatformAiCard() {
  const toast = useToast()
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<CredentialView | null>(null)
  const [apiKey, setApiKey] = useState("")
  // 用户有没有真的动过输入框。没动过就显示掩码、提交时不带 apiKey(服务端语义:留空 = 保留原密钥);
  // 动过才把输入当成一把新密钥。少了这个标记,掩码字符串会被当成真 key 存进去。
  const [keyTouched, setKeyTouched] = useState(false)
  const [showKey, setShowKey] = useState(false)
  const [advanced, setAdvanced] = useState(false)
  const [baseUrl, setBaseUrl] = useState("")
  const [chatBaseUrl, setChatBaseUrl] = useState("")
  const [chatModel, setChatModel] = useState("")
  const [status, setStatus] = useState<Status>({ kind: "idle" })
  const [balance, setBalance] = useState<ProviderBalance | null>(null)

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/ai")
    if (!res.ok) {
      setLoading(false)
      return
    }
    // 接口直接回这一把的状态(全站只有一把,不再是数组)
    const found = (await res.json()) as CredentialView
    setView(found)
    setBaseUrl(found.baseUrl)
    setChatBaseUrl(found.chatBaseUrl)
    setChatModel(found.chatModel)
    setLoading(false)
  }, [])

  useEffect(() => {
    const t = setTimeout(() => void load(), 0) // 异步首载(避免 effect 内同步 setState)
    return () => clearTimeout(t)
  }, [load])

  async function importLegacy() {
    setStatus({ kind: "busy", label: "导入中" })
    try {
      const res = await fetch("/api/admin/ai", { method: "POST" })
      const body = (await res.json().catch(() => null)) as (CredentialView & { error?: string }) | null
      if (!res.ok) throw new Error(body?.error ?? "导入失败")
      setView(body ?? null)
      setBalance(null)
      setKeyTouched(false)
      setApiKey("")
      toast("已导入为平台密钥,建议点「测试连通」确认一下", "success")
    } catch (e) {
      toast(e instanceof Error ? e.message : "导入失败", "error")
    } finally {
      setStatus({ kind: "idle" })
    }
  }

  async function save() {
    // 已配置时允许留空:那是「只改高级项、保留现有密钥」(服务端同样语义)
    if (!keyTouched && !view?.configured) {
      toast("请先填写 API Key", "error")
      return
    }
    setStatus({ kind: "busy", label: "保存中" })
    const res = await fetch("/api/admin/ai", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      // 没动过输入框就不发 apiKey:那是「只改高级项、保留现有密钥」
      body: JSON.stringify({
        apiKey: keyTouched ? apiKey : "",
        baseUrl,
        chatBaseUrl,
        chatModel,
      }),
    })
    const data = (await res.json().catch(() => ({}))) as { credential?: CredentialView; error?: string }
    if (!res.ok) {
      setStatus({ kind: "idle" })
      toast(data.error ?? "保存失败,请重试", "error")
      return
    }
    setApiKey("") // 存完就把明文从页面上抹掉
    setKeyTouched(false) // 回到掩码展示(服务端已回传新的 apiKeyMasked)
    setView(data.credential ?? null)
    setBalance(null)
    setStatus({ kind: "idle" })
    toast("密钥已保存,画布上的生成会用它")
  }

  async function test() {
    setStatus({ kind: "busy", label: "测试中" })
    const res = await fetch("/api/admin/ai/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      // 动过就测这把新的(还没保存也能先验);没动就测库里已存的
      body: JSON.stringify({
        apiKey: keyTouched ? apiKey : "",
        baseUrl,
        chatBaseUrl,
        chatModel,
      }),
    })
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
    if (!res.ok || !data.ok) {
      setStatus({ kind: "idle" })
      // 供应商的原话很有信息量(密钥无效/欠费/模型无权限),原样带给用户
      toast("连通失败", "error", { description: data.error ?? "调用没成功,请检查密钥" })
      return
    }
    setStatus({ kind: "idle" })
    toast("连通正常,这把密钥可用")
  }

  /// 每次点击都查询供应商，失败时清除上次余额以免把旧值当成当前值。
  async function refreshBalance() {
    setStatus({ kind: "busy", label: "查询余额中" })
    setBalance(null)
    try {
      const res = await fetch("/api/admin/ai/balance", { cache: "no-store" })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "查询供应商余额失败")
      setBalance(data as ProviderBalance)
    } catch (error) {
      toast(error instanceof Error ? error.message : "查询供应商余额失败", "error")
    } finally {
      setStatus({ kind: "idle" })
    }
  }

  async function remove() {
    setStatus({ kind: "busy", label: "删除中" })
    const res = await fetch("/api/admin/ai", { method: "DELETE" })
    if (!res.ok) {
      setStatus({ kind: "idle" })
      toast("删除失败,请重试", "error")
      return
    }
    setApiKey("")
    setKeyTouched(false)
    setView(null)
    setBalance(null)
    setBaseUrl("")
    setChatBaseUrl("")
    setChatModel("")
    setStatus({ kind: "idle" })
    toast("密钥已删除", "info", { description: "画布上的生成会停用,直到重新填一把密钥" })
  }

  const busy = status.kind === "busy"

  return (
    <section className="mb-5 rounded-xl border border-border bg-card p-6 shadow-sm">
      <div className="mb-1 flex items-center justify-between gap-4">
        <h3 className="font-heading text-lg font-semibold tracking-tight text-ink">AI 服务</h3>
        {!loading && (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ${
              view?.configured
                ? "bg-sage/10 text-sage"
                : "bg-destructive/10 text-destructive"
            }`}
          >
            {view?.configured ? (
              <>
                <Check className="h-3 w-3" />
                已配置 · sk-…{view.apiKeyMasked.slice(-4)}
              </>
            ) : (
              <>
                <TriangleAlert className="h-3 w-3" />
                未配置
              </>
            )}
          </span>
        )}
      </div>
      <p className="mb-5 text-sm leading-relaxed text-muted-foreground">
        画布和工作流使用同一把平台 API Key，生成费用由 AI 服务商从平台账户扣除。
        密钥加密保存，页面只显示末 4 位。
      </p>

      {loading ? (
        <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          读取中…
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <label className="block">
            <span className="mb-2 block text-xs tracking-[0.16em] text-muted-foreground">
              API KEY
            </span>
            <div className="flex items-center gap-2">
              <input
                // 未动过时展示服务端拼好的掩码,且必须用 text ——
                // 掩码本身已经是安全的,再套 password 会渲染成一排圆点,那还不如不显示
                type={keyTouched && !showKey ? "password" : "text"}
                value={keyTouched ? apiKey : (view?.apiKeyMasked ?? "")}
                onChange={(e) => setApiKey(e.target.value)}
                onFocus={() => {
                  // 聚焦即从掩码切成空输入框。不这么做的话,新字符会接在掩码后面
                  // 拼成「sk-xxxxxxxxOQ8G + 你输的」一串废密钥。
                  if (!keyTouched) {
                    setKeyTouched(true)
                    setApiKey("")
                  }
                }}
                onBlur={() => {
                  // 点进来又没输就点走:还原掩码,跟没动过一样(否则会像"我把密钥删了")
                  if (!apiKey.trim()) {
                    setKeyTouched(false)
                    setShowKey(false)
                  }
                }}
                placeholder={view?.configured ? "留空则保持现有密钥不变" : "sk-…"}
                autoComplete="off"
                spellCheck={false}
                className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm text-ink outline-none transition-colors placeholder:font-sans placeholder:text-muted-foreground/60 focus:border-vermilion"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                // 未动过时框里是掩码,没有明文可隐藏——禁掉,免得点了没反应
                disabled={!keyTouched}
                aria-label={showKey ? "隐藏密钥" : "显示密钥"}
                title={keyTouched ? (showKey ? "隐藏" : "显示") : "已保存的密钥不回显明文"}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground transition-colors hover:border-foreground/20 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </label>

          <button
            type="button"
            onClick={() => setAdvanced((v) => !v)}
            className="self-start text-xs text-muted-foreground transition-colors hover:text-ink"
          >
            {advanced ? "收起高级选项" : "高级选项(基址 / 默认模型)"}
          </button>

          {advanced && (
            <div className="grid gap-3 rounded-lg border border-border bg-background p-4 sm:grid-cols-3">
              {/* 占位符不写具体域名:那会把供货渠道暴露给用户。留空即用默认值 */}
              <Field label="图像/视频基址" value={baseUrl} onChange={setBaseUrl} placeholder="留空用默认" />
              <Field label="文本基址" value={chatBaseUrl} onChange={setChatBaseUrl} placeholder="留空用默认" />
              <Field label="默认文本模型" value={chatModel} onChange={setChatModel} placeholder="留空用默认" />
            </div>
          )}

          {/* 从停用的个人密钥导入。**只在还没配平台密钥、且旧数据确实存在时出现** ——
              配好之后这个入口就没意义了,留着只会让人误点覆盖掉现在这把。
              不做自动迁移:那等于「升级一下,某人的私人密钥悄悄变成全站公用」,
              这种事该由人点头 */}
          {!view?.configured && view?.legacy?.available && (
            <div className="rounded-lg border border-border bg-background p-3.5">
              <p className="text-sm text-ink">可以从停用的个人密钥导入</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                旧版每人各配一把密钥,现在改成全站一把。检测到一把属于{" "}
                <span className="text-ink">{view.legacy.email ?? "某个账号"}</span> 的旧密钥
                {view.legacy.hint && `(sk-…${view.legacy.hint})`}。
                明文连我们自己也看不到,所以这是**唯一**不用重新找一遍 key 的路。
              </p>
              <button
                type="button"
                onClick={importLegacy}
                disabled={busy}
                className="mt-3 inline-flex items-center gap-2 rounded-full border border-border px-3.5 py-1.5 text-sm text-ink transition-colors hover:border-foreground/30 disabled:opacity-60"
              >
                {busy && status.label === "导入中" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                导入为平台密钥
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={save}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm text-paper transition-colors hover:bg-vermilion disabled:opacity-60"
            >
              {busy && status.label === "保存中" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              保存
            </button>
            <button
              type="button"
              onClick={test}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm text-ink transition-colors hover:border-foreground/30 disabled:opacity-60"
            >
              {busy && status.label === "测试中" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              测试连通
            </button>
            {view?.configured && (
              <button
                type="button"
                onClick={refreshBalance}
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm text-ink transition-colors hover:border-foreground/30 disabled:opacity-60"
              >
                {busy && status.label === "查询余额中" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                查询服务商余额
              </button>
            )}
            {view?.configured && (
              <button
                type="button"
                onClick={remove}
                disabled={busy}
                className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-destructive/30 bg-destructive/[0.07] px-4 py-2 text-sm font-medium text-destructive transition-colors hover:border-destructive/50 hover:bg-destructive/15 disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                删除密钥
              </button>
            )}
          </div>

          {balance && (
            <div className="space-y-1 text-sm text-ink" aria-live="polite">
              <p>服务商账户余额 · {balance.accountRemaining.toLocaleString("zh-CN", { maximumFractionDigits: 4 })} 积分</p>
              <p>当前密钥剩余额度 · {balance.keyRemaining === null
                ? "无限额"
                : `${balance.keyRemaining.toLocaleString("zh-CN", { maximumFractionDigits: 4 })} 积分`}</p>
              <p className="text-xs text-muted-foreground">查询时间 · {new Date(balance.checkedAt).toLocaleString("zh-CN")}</p>
            </div>
          )}

          {view?.updatedAt && (
            <p className="text-xs text-muted-foreground">
              最后更新:{new Date(view.updatedAt).toLocaleString("zh-CN")}
            </p>
          )}
        </div>
      )}
    </section>
  )
}

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder: string
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs text-muted-foreground">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        spellCheck={false}
        className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-vermilion"
      />
    </label>
  )
}
