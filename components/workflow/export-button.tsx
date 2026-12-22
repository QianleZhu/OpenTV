"use client"

// 导出素材包按钮。
//
// 先校验导出条件，再交给浏览器下载，避免页面持有完整 ZIP。
import { useState } from "react"
import { Download, Loader2 } from "lucide-react"
import { useToast } from "@/components/ui/toast"
import { cn } from "@/lib/utils"

export function ExportButton({
  projectId,
  episodeId,
  filename,
  className,
  label = "导出素材包",
}: {
  projectId: string
  episodeId: string
  /// 落盘文件名(不含 .zip)
  filename: string
  className?: string
  label?: string
}) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)

  async function run() {
    if (busy) return
    setBusy(true)
    try {
      const url = `/api/projects/${projectId}/episodes/${episodeId}/export`
      const res = await fetch(url + "?check")
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(err.error ?? `HTTP ${res.status}`)
      }
      const a = document.createElement("a")
      a.href = url
      a.download = `${filename.replace(/[\\/:*?"<>|]/g, "_")}-素材包.zip`
      document.body.appendChild(a)
      a.click()
      a.remove()
      toast("素材包已开始下载", "success", {
        description: `插画按序号命名,台词.txt 一行一句`,
      })
    } catch (e) {
      toast("导出失败", "error", { description: e instanceof Error ? e.message : "请稍后重试" })
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      onClick={() => void run()}
      disabled={busy}
      title="插画 + 台词 + SRT,去剪映配音精剪"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-[11px] font-medium text-ink transition-colors hover:border-foreground/20 disabled:opacity-60",
        className,
      )}
    >
      {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
      {busy ? "打包中…(图多要等一会)" : label}
    </button>
  )
}
