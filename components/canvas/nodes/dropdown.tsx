"use client"

// 轻量下拉(替代原生 select):参数条 / 模型选择共用。

import { useState } from "react"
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
