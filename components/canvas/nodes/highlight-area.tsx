"use client"

// 可编辑 + 资产名高亮的提示词输入框:
// 底层 div 渲染高亮文本(@资产名 → 强调色),上层 textarea 文字透明只留光标,
// 两层字体度量完全一致、滚动同步——既可编辑又有高亮(textarea 本身无法富文本)。
//
// 只高亮带 @ 的引用,裸名字不高亮:高亮的含义是「这个词会被解析成参考图引用」,
// 而解析器(lib/script/refs.ts)只认 @名字。裸名字也标成高亮就是在骗人——
// 用户以为写了「模特」就引用上了,实际生成时那句话什么也没引用到。

import { useRef, useState, type KeyboardEvent, type RefObject } from "react"
import { cn } from "@/lib/utils"

function esc(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/// 把文本中的 @资产名 / @imageN / @videoN / @audioN(及历史的中文形式)渲染成高亮 span(按名长优先,避免子串抢占)
export function renderHighlighted(text: string, names: string[]) {
  if (!text) return null
  const valid = [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length)
  const parts = [
    "@(?:image|video|audio)\\d+",
    "@图片\\d+",
    "@视频\\d+",
    "@音频\\d+",
    ...(valid.length ? [`@(?:${valid.map(esc).join("|")})`] : []),
  ]
  const re = new RegExp(`(${parts.join("|")})`, "g")
  const set = new Set(valid)
  // 位置引用的两种形式:现在的英文(@image1)和历史的中文(@图片1)。
  // **这里和上面 split 用的 parts 必须同步** —— 只加一处的话正则切出来了、
  // 判断又不认,结果一个都不高亮(踩过)
  const isRef = (p: string) =>
    /^@(?:image|video|audio)\d+$/i.test(p) ||
    /^@(?:图片|视频|音频)\d+$/.test(p) ||
    (p.startsWith("@") && set.has(p.slice(1)))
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
  maxHeight,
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
  /// textarea 的最大高度(px)。限高放在 textarea(自身滚动),高亮层随之,不放 wrapper
  maxHeight?: number
}) {
  const backRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLTextAreaElement>(null)
  const setTa = (el: HTMLTextAreaElement | null) => {
    innerRef.current = el
    if (taRef) taRef.current = el
  }

  // 本地缓冲:打字用本地 state(同步、光标稳定);外部落库(异步 updateNodeData/store)不干扰输入。
  // 关键:prevValue 只跟踪「外部 value」——emit 绝不改它。否则独立节点 updateNodeData 异步,
  // emit 后那次重渲 value 仍是旧值而 prevValue 已被改新 → 误判为外部改动、把 local 重置 → 光标跳。
  const [local, setLocal] = useState(value)
  const [prevValue, setPrevValue] = useState(value)
  if (value !== prevValue) {
    // 外部 value 真正变化(切节点/合成完成)→ 渲染期同步(React 官方“渲染期调整状态”模式)
    setPrevValue(value)
    setLocal(value)
  }

  const emit = (next: string) => {
    setLocal(next)
    onChange(next)
  }

  return (
    <div className={cn("relative w-full overflow-hidden", className)}>
      <div
        ref={backRef}
        aria-hidden
        style={maxHeight ? { maxHeight } : undefined}
        className={cn(padClass, "pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words text-ink")}
      >
        {renderHighlighted(local, names)}
        {"​"}
      </div>
      <textarea
        ref={setTa}
        value={local}
        onChange={(e) => emit(e.target.value)}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
        // 拖入引用(如参考图 @名字):手动接管 drop——RF 容器的 user-select:none
        // 在部分浏览器会阻断 textarea 的原生 drop 插入
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("text/plain")) e.preventDefault()
        }}
        onDrop={(e) => {
          const token = e.dataTransfer.getData("text/plain")
          if (!token) return
          e.preventDefault()
          const ta = e.currentTarget
          // **插到「放下的位置」,不是 selectionStart**:拖拽时输入框通常没聚焦,
          // selectionStart 是「上次离开时的位置」(打完字往往就是末尾)—— 于是无论往哪儿放
          // 都插到末尾,看起来就是「光标一下跳到最后」。
          const at = caretIndexFromPoint(ta, e.clientX, e.clientY)
          const start = at ?? (document.activeElement === ta ? (ta.selectionStart ?? local.length) : local.length)
          const end = at !== null ? at : (document.activeElement === ta ? (ta.selectionEnd ?? start) : start)
          // 紧挨着别的字时补空格,不然会粘成「戏服@模特」这种,读起来像一个词
          const before = local.slice(0, start)
          const after = local.slice(end)
          const lead = before && !/\s$/.test(before) ? " " : ""
          const tail = after && !/^\s/.test(after) ? " " : ""
          const insert = `${lead}${token}${tail}`
          emit(before + insert + after)
          // local 是本地 state,重渲是同步的;但要等这一帧画完再放光标,否则会被覆盖
          requestAnimationFrame(() => {
            ta.focus()
            const p = start + lead.length + token.length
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
        style={maxHeight ? { maxHeight } : undefined}
        className={cn(
          padClass,
          "relative block w-full overflow-y-auto bg-transparent text-transparent caret-ink outline-none placeholder:text-muted-foreground/50",
          resizable ? "resize-y" : "resize-none",
        )}
      />
    </div>
  )
}

/// 把「鼠标放下的屏幕坐标」换算成 textarea 里的字符下标。
///
/// 为什么不能用 selectionStart:拖拽时输入框往往根本没聚焦,那个值是上次离开时的位置。
/// 两套 API 名字不同(标准 caretPositionFromPoint / WebKit 系 caretRangeFromPoint),
/// 都对 textarea 支持得不算统一 —— 所以拿不到就返回 null,由调用方回落,
/// 不要在这儿硬猜一个下标。
function caretIndexFromPoint(ta: HTMLTextAreaElement, x: number, y: number): number | null {
  const doc = ta.ownerDocument as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
    caretRangeFromPoint?: (x: number, y: number) => Range | null
  }
  try {
    const pos = doc.caretPositionFromPoint?.(x, y)
    if (pos && typeof pos.offset === "number" && isInside(ta, pos.offsetNode)) return pos.offset
    const range = doc.caretRangeFromPoint?.(x, y)
    if (range && isInside(ta, range.startContainer)) return range.startOffset
  } catch {
    /* 个别浏览器在 textarea 上会抛;当作拿不到 */
  }
  return null
}

/// 命中的节点是不是这个 textarea(它的内部文本节点不在普通 DOM 树里,
/// 所以 contains 不一定为真,要连元素本身一起认)
function isInside(ta: HTMLTextAreaElement, node: Node | null): boolean {
  return !!node && (node === ta || ta.contains(node))
}
