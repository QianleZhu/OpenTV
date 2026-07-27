"use client"

// 轻量下拉(替代原生 select):参数条 / 模型选择共用。
// RichDropdown:LibTV 式富下拉——图标块 + 名称 + 一句话描述 + 右侧预估时长徽标,支持灰显占位项。

import { useState, type ComponentType } from "react"
import { ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"

export function Dropdown({
  value,
  options,
  onChange,
  disabled,
  size = "sm",
}: {
  value?: string
  options: { value: string; label: string }[]
  onChange: (v: string) => void
  disabled?: boolean
  size?: "sm" | "xs"
}) {
  const [open, setOpen] = useState(false)
  const cur = options.find((o) => o.value === value)?.label ?? "选择"
  return (
    <div className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex items-center gap-1 rounded-lg border border-border bg-background text-muted-foreground transition-colors hover:text-ink disabled:opacity-40",
          size === "sm" ? "px-2.5 py-1.5 text-xs" : "px-2 py-1 text-[11px]",
        )}
      >
        {cur}
        <ChevronDown className="h-3 w-3" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-[70]" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-full z-[71] mt-1 max-h-56 min-w-[130px] overflow-y-auto rounded-lg border border-border bg-card p-1 shadow-lg">
            {options.map((o) => (
              <button
                key={o.value}
                type="button"
                onClick={() => {
                  onChange(o.value)
                  setOpen(false)
                }}
                className={cn(
                  "flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-accent",
                  o.value === value ? "text-ink" : "text-muted-foreground",
                )}
              >
                {o.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export type RichOption = {
  value: string
  label: string
  description?: string
  eta?: string // 右侧徽标(预估时长等)
  icon?: ComponentType<{ className?: string }>
  disabled?: boolean // 灰显占位(即将开放)
}

export function RichDropdown({
  value,
  options,
  onChange,
  disabled,
  header,
  triggerIcon: TriggerIcon,
}: {
  value?: string
  options: RichOption[]
  onChange: (v: string) => void
  disabled?: boolean
  /// 面板顶部小标题(如「视频生成模式」)
  header?: string
  triggerIcon?: ComponentType<{ className?: string }>
}) {
  const [open, setOpen] = useState(false)
  const cur = options.find((o) => o.value === value)
  return (
    <div className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:text-ink disabled:opacity-40"
      >
        {TriggerIcon && <TriggerIcon className="h-3 w-3" />}
        {cur?.label ?? "选择"}
        <ChevronDown className="h-3 w-3" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-[70]" onClick={() => setOpen(false)} />
          <div className="absolute bottom-full left-0 z-[71] mb-1 max-h-72 w-64 overflow-y-auto rounded-xl border border-border bg-card p-1.5 shadow-xl">
            {header && <p className="px-2.5 pb-1 pt-1.5 text-[11px] text-muted-foreground">{header}</p>}
            {options.map((o) => {
              const Icon = o.icon
              const active = o.value === value
              return (
                <button
                  key={o.value}
                  type="button"
                  disabled={o.disabled}
                  title={o.disabled ? `${o.label}(即将开放)` : undefined}
                  onClick={() => {
                    if (o.disabled) return
                    onChange(o.value)
                    setOpen(false)
                  }}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors",
                    o.disabled ? "cursor-not-allowed opacity-40" : "hover:bg-accent",
                    active && "bg-accent",
                  )}
                >
                  {Icon && (
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground">
                      <Icon className="h-4 w-4" />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-xs font-medium", active ? "text-ink" : "text-ink/90")}>
                      {o.label}
                    </span>
                    {o.description && (
                      <span className="block truncate text-[11px] text-muted-foreground">{o.description}</span>
                    )}
                  </span>
                  {o.eta && (
                    <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-[10px] text-muted-foreground">
                      {o.eta}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
