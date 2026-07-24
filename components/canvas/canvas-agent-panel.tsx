"use client"

import { Sparkles, PanelRightClose, ArrowUp, FileText, Clapperboard, UserRound } from "lucide-react"

/// 画布右侧的 Agent copilot 侧栏。第一步只做 UI 壳(可收起 + 聊天界面),
/// 真实对话/建节点能力等节点体系 + 专用 copilot 工具就绪后再接。
/// 见 docs/specs/2026-07-24-canvas-dual-form-architecture.md。

const SUGGESTIONS = [
  { icon: FileText, label: "帮我写一版剧本" },
  { icon: Clapperboard, label: "拆成分镜脚本" },
  { icon: UserRound, label: "设计一个角色" },
]

export function CanvasAgentPanel({ onClose }: { onClose: () => void }) {
  return (
    <div className="flex h-full w-full flex-col bg-card">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-background ring-1 ring-foreground/[0.03]">
            <Sparkles className="h-4 w-4 text-vermilion" />
          </span>
          <div className="leading-tight">
            <div className="text-sm font-medium text-ink">画布助手</div>
            <div className="text-[11px] text-muted-foreground">Agent · Beta</div>
          </div>
        </div>
        <button
          onClick={onClose}
          aria-label="收起侧栏"
          className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
        >
          <PanelRightClose className="h-4 w-4" />
        </button>
      </div>

      <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <div className="relative">
          <div aria-hidden className="absolute inset-0 -z-10 rounded-full bg-vermilion/10 blur-2xl" />
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-border bg-background shadow-sm ring-1 ring-foreground/[0.03]">
            <Sparkles className="h-5 w-5 text-vermilion" strokeWidth={1.75} />
          </div>
        </div>
        <p className="mt-4 text-sm font-medium text-ink">从一句话开始</p>
        <p className="mt-1.5 max-w-[15rem] text-xs leading-relaxed text-muted-foreground">
          我会帮你在画布上创作——建节点、写剧本、调分镜。对话能力正在接入中。
        </p>

        <div className="mt-6 flex w-full flex-col gap-2">
          {SUGGESTIONS.map(({ icon: Icon, label }) => (
            <button
              key={label}
              disabled
              className="flex w-full items-center gap-2.5 rounded-xl border border-border bg-background/60 px-3 py-2.5 text-left text-xs text-muted-foreground opacity-70"
            >
              <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="border-t border-border p-3">
        <div className="flex items-end gap-2 rounded-2xl border border-border bg-background px-3 py-2.5 shadow-sm transition-colors focus-within:border-vermilion/60 focus-within:ring-1 focus-within:ring-vermilion/30">
          <textarea
            rows={1}
            disabled
            placeholder="即将开放…"
            className="max-h-32 flex-1 resize-none bg-transparent text-sm text-ink outline-none placeholder:text-muted-foreground/50 disabled:cursor-not-allowed"
          />
          <button
            disabled
            aria-label="发送"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink text-paper opacity-40"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  )
}
