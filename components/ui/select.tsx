"use client"

import { useState } from "react"
import { Select as List } from "@base-ui/react/select"
import { Check, ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"

export type SelectOption = { value: string; label: string }

// 在节点和滚动面板外定位菜单。模态框内的菜单必须留在当前顶层容器。
export function Select({ value, options, onChange, placeholder = "请选择…", label, disabled, compact }: {
  value?: string
  options: readonly SelectOption[]
  onChange: (value: string) => void
  placeholder?: string
  label?: string
  disabled?: boolean
  compact?: boolean
}) {
  const [container, setContainer] = useState<HTMLElement | null>(null)
  return (
    <List.Root items={options} value={value ?? null} disabled={disabled} modal={false}
      onValueChange={next => { if (next !== null) onChange(next) }}>
      <List.Trigger aria-label={label} onPointerDown={e => setContainer(e.currentTarget.closest("dialog"))}
        onFocus={e => setContainer(e.currentTarget.closest("dialog"))}
        className={cn("nodrag flex min-w-0 items-center justify-between gap-2 rounded-lg border border-border bg-background text-ink transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-vermilion disabled:opacity-40",
          compact ? "h-7 max-w-full px-2 text-xs" : "h-9 w-full px-3 text-sm")}>
        <List.Value placeholder={placeholder} className="truncate" />
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
      </List.Trigger>
      <List.Portal container={container ?? undefined}>
        <List.Positioner alignItemWithTrigger={false} sideOffset={5} className="nodrag nowheel z-[200]">
          <List.Popup className="max-h-[min(16rem,var(--available-height))] min-w-[var(--anchor-width)] max-w-[min(22rem,var(--available-width))] overflow-y-auto overscroll-contain rounded-xl border border-border bg-card p-1 text-sm text-ink shadow-lg">
            {options.map(item => (
              <List.Item key={item.value} value={item.value} className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-1.5 outline-none data-highlighted:bg-accent">
                <List.ItemText>{item.label}</List.ItemText>
                <List.ItemIndicator><Check className="size-4 text-vermilion" /></List.ItemIndicator>
              </List.Item>
            ))}
          </List.Popup>
        </List.Positioner>
      </List.Portal>
    </List.Root>
  )
}
