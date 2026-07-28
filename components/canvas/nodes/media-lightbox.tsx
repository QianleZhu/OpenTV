"use client"

// 媒体预览:全屏查看图片/视频。点任意处 / ✕ / Esc 关闭。

import { useEffect } from "react"
import { createPortal } from "react-dom"
import { X } from "lucide-react"

export function MediaLightbox({
  url,
  kind,
  alt,
  onClose,
}: {
  url: string
  kind: "image" | "video"
  alt?: string
  onClose: () => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-foreground/85 p-6" onClick={onClose}>
      <button
        onClick={onClose}
        className="absolute right-5 top-5 flex h-9 w-9 items-center justify-center rounded-lg text-paper transition-colors hover:bg-paper/10"
      >
        <X className="h-5 w-5" />
      </button>
      {kind === "video" ? (
        <video src={url} controls autoPlay onClick={(e) => e.stopPropagation()} className="max-h-full max-w-full rounded-lg shadow-2xl" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={alt ?? ""} onClick={(e) => e.stopPropagation()} className="max-h-full max-w-full rounded-lg object-contain shadow-2xl" />
      )}
    </div>,
    document.body,
  )
}
