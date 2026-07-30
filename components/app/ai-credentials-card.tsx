"use client"

// 设置页的「AI 服务」卡片:填自己的 Evolink API Key。
// 密钥存在工作区(组织)名下、加密落库;这里永远只显示尾 4 位,不回显明文。

import { useCallback, useEffect, useState } from "react"
import { Check, Eye, EyeOff, Loader2, Trash2, TriangleAlert } from "lucide-react"
import { useToast } from "@/components/ui/toast"

type CredentialView = {
  provider: string
  configured: boolean
  apiKeyHint: string
  baseUrl: string
  chatBaseUrl: string
  chatModel: string
  updatedAt: string | null
}

/// 成功/失败都交给 toast,这里只管按钮的忙碌态
type Status = { kind: "idle" } | { kind: "busy"; label: string }

const PROVIDER = "evolink"

export function AiCredentialsCard() {
  const toast = useToast()
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<CredentialView | null>(null)
  const [apiKey, setApiKey] = useState("")
  const [showKey, setShowKey] = useState(false)
  const [advanced, setAdvanced] = useState(false)
  const [baseUrl, setBaseUrl] = useState("")
  const [chatBaseUrl, setChatBaseUrl] = useState("")
  const [chatModel, setChatModel] = useState("")
  const [status, setStatus] = useState<Status>({ kind: "idle" })

  const load = useCallback(async () => {
    const res = await fetch("/api/credentials")
    if (!res.ok) {
      setLoading(false)
      return
    }
    const data = (await res.json()) as { credentials: CredentialView[] }
    const found = data.credentials.find((c) => c.provider === PROVIDER) ?? null
    setView(found)
    setBaseUrl(found?.baseUrl ?? "")
    setChatBaseUrl(found?.chatBaseUrl ?? "")
    setChatModel(found?.chatModel ?? "")
    setLoading(false)
  }, [])

  useEffect(() => {
    const t = setTimeout(() => void load(), 0) // 异步首载(避免 effect 内同步 setState)
    return () => clearTimeout(t)
  }, [load])

  async function save() {
    // 已配置时允许留空:那是「只改高级项、保留现有密钥」(服务端同样语义)
    if (!apiKey.trim() && !view?.configured) {
      toast("请先填写 API Key", "error")
      return
    }
    setStatus({ kind: "busy", label: "保存中" })
    const res = await fetch("/api/credentials", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: PROVIDER, apiKey, baseUrl, chatBaseUrl, chatModel }),
    })
    const data = (await res.json().catch(() => ({}))) as { credential?: CredentialView; error?: string }
    if (!res.ok) {
      setStatus({ kind: "idle" })
      toast(data.error ?? "保存失败,请重试", "error")
      return
    }
    setApiKey("") // 存完就把明文从页面上抹掉
    setView(data.credential ?? null)
    setStatus({ kind: "idle" })
    toast("密钥已保存,画布上的生成会用它")
  }

  async function test() {
    setStatus({ kind: "busy", label: "测试中" })
    const res = await fetch("/api/credentials/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: PROVIDER, apiKey, baseUrl, chatBaseUrl, chatModel }),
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

  async function remove() {
    setStatus({ kind: "busy", label: "删除中" })
    const res = await fetch(`/api/credentials?provider=${PROVIDER}`, { method: "DELETE" })
    if (!res.ok) {
      setStatus({ kind: "idle" })
      toast("删除失败,请重试", "error")
      return
    }
    setApiKey("")
    setView(null)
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
                已配置 · sk-…{view.apiKeyHint}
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
        画布上的写剧本、排分镜、生图、生视频都用你自己的 Evolink 密钥,费用记在你的账上。
        密钥加密保存在当前工作区名下,保存后页面只显示尾 4 位。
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
              EVOLINK API KEY
            </span>
            <div className="flex items-center gap-2">
              <input
                type={showKey ? "text" : "password"}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={view?.configured ? "留空则保持现有密钥不变" : "sk-…"}
                autoComplete="off"
                spellCheck={false}
                className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm text-ink outline-none transition-colors placeholder:font-sans placeholder:text-muted-foreground/60 focus:border-vermilion"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? "隐藏密钥" : "显示密钥"}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground transition-colors hover:border-foreground/20 hover:text-ink"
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
              <Field label="图像/视频基址" value={baseUrl} onChange={setBaseUrl} placeholder="https://api.evolink.ai" />
              <Field label="文本基址" value={chatBaseUrl} onChange={setChatBaseUrl} placeholder="https://direct.evolink.ai" />
              <Field label="默认文本模型" value={chatModel} onChange={setChatModel} placeholder="gpt-5.1-chat" />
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
                onClick={remove}
                disabled={busy}
                className="ml-auto inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-destructive disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                删除密钥
              </button>
            )}
          </div>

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
