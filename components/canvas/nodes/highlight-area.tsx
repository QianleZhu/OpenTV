"use client"

// 可编辑 + 资产名高亮的提示词输入框:
// 底层 div 渲染高亮文本(@资产名 / 资产名 → 强调色),上层 textarea 文字透明只留光标,
// 两层字体度量完全一致、滚动同步——既可编辑又有高亮(textarea 本身无法富文本)。

import { useRef, type KeyboardEvent, type RefObject } from "react"
import { cn } from "@/lib/utils"

function esc(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/// 把文本中的 @资产名 / 资产名 / @图片N 渲染成高亮 span(按名长优先,避免子串抢占)
export function renderHighlighted(text: string, names: string[]) {
  if (!text) return null
  const valid = [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length)
  const parts = ["@图片\\d+", "@视频\\d+", ...(valid.length ? [`@?(?:${valid.map(esc).join("|")})`] : [])]
  const re = new RegExp(`(${parts.join("|")})`, "g")
  const set = new Set(valid)
  const isRef = (p: string) => /^@(图片|视频)\d+$/.test(p) || set.has(p.startsWith("@") ? p.slice(1) : p)
  return (
    <>
      {text.split(re).map((p, i) =>
        p && isRef(p) ? (
          // 注意:高亮 span 不能有 padding(会改变文字度量,与上层 textarea 错位)
          <span key={i} className="rounded-[3px] bg-vermilion/10 font-medium text-vermilion">
            {p}
          </span>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  )
}

export function HighlightArea({
  value,
  names,
  onChange,
  onBlur,
  onKeyDown,
  rows = 6,
  placeholder,
  className,
  padClass = "px-3 py-2 text-xs leading-relaxed",
  resizable = true,
  taRef,
}: {
  value: string
  names: string[]
  onChange: (v: string) => void
  onBlur?: () => void
  onKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement>) => void
  rows?: number
  placeholder?: string
  className?: string
  /// 两层共用的字号/行高/内边距(必须一致,否则错位)
  padClass?: string
  resizable?: boolean
  /// 需要外部聚焦时传入(如脚本节点 composer)
  taRef?: RefObject<HTMLTextAreaElement | null>
}) {
  const backRef = useRef<HTMLDivElement>(null)
  return (
    <div className={cn("relative w-full overflow-hidden", className)}>
      <div
        ref={backRef}
        aria-hidden
        className={cn(padClass, "pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words text-ink")}
      >
        {renderHighlighted(value, names)}
        {"​"}
      </div>
      <textarea
        ref={taRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
        // 拖入引用(如参考图 @图片N):手动接管 drop——RF 容器的 user-select:none
        // 在部分浏览器会阻断 textarea 的原生 drop 插入
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("text/plain")) e.preventDefault()
        }}
        onDrop={(e) => {
          const token = e.dataTransfer.getData("text/plain")
          if (!token) return
          e.preventDefault()
          const ta = e.currentTarget
          const start = ta.selectionStart ?? value.length
          const end = ta.selectionEnd ?? start
          const next = value.slice(0, start) + token + value.slice(end)
          onChange(next)
          requestAnimationFrame(() => {
            ta.focus()
            const p = start + token.length
            ta.setSelectionRange(p, p)
          })
        }}
        onScroll={(e) => {
          if (backRef.current) {
            backRef.current.scrollTop = e.currentTarget.scrollTop
            backRef.current.scrollLeft = e.currentTarget.scrollLeft
          }
        }}
        rows={rows}
        placeholder={placeholder}
        className={cn(
          padClass,
          "relative block w-full bg-transparent text-transparent caret-ink outline-none placeholder:text-muted-foreground/50",
          resizable ? "resize-y" : "resize-none",
        )}
      />
    </div>
  )
}
