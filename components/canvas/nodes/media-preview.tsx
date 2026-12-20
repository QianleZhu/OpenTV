"use client"

import { memo, useEffect, useRef, useState, type RefObject } from "react"
import { Play } from "lucide-react"

/// 只处理已验证的公开 OSS 直链，签名地址和其他来源使用原始资源。
function previewUrl(src: string, operation: string) {
  if (!/^https:\/\/[^/]+\.oss-[\w-]+\.aliyuncs\.com\/[^?#]+$/i.test(src)) return
  return `${src}?x-oss-process=${operation}`
}

// 同一画布共用观察器。首次靠近视口后保留内容，平移时播放和暂停进度都能延续。
const observers = new WeakMap<Element, IntersectionObserver>()
const reveal = new WeakMap<Element, () => void>()

/// 观察卡片外壳，让未加载的媒体也能参与节点测量。
function useNearCanvas() {
  const ref = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const card = ref.current
    const root = card?.closest(".react-flow")
    if (!card || !root) return
    let observer = observers.get(root)
    if (!observer) {
      observer = new IntersectionObserver((entries, current) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          current.unobserve(entry.target)
          reveal.get(entry.target)?.()
          reveal.delete(entry.target)
        }
      }, { root, rootMargin: "300px" })
      observers.set(root, observer)
    }
    reveal.set(card, () => setNear(true))
    observer.observe(card)
    return () => {
      observer.unobserve(card)
      reveal.delete(card)
    }
  }, [])
  return { ref, near }
}

/// 预览加载失败时回到源图，拖拽引用和生成参数始终使用原地址。
export function PreviewImage({ src, alt, className, imageRef, ratio, width = 128 }: {
  src: string
  alt: string
  className: string
  imageRef?: RefObject<HTMLImageElement | null>
  ratio?: string
  width?: 128 | 768
}) {
  const [failed, setFailed] = useState<string>()
  const preview = previewUrl(src, `image/resize,w_${width}`)
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img ref={imageRef} src={failed === src ? src : preview ?? src} alt={alt}
      draggable={false} className={className}
      style={ratio ? { aspectRatio: `auto ${ratio}` } : undefined}
      onError={() => setFailed(src)} />
  )
}

/// 封面失败依然可以播放。播放结束释放原生控件，暂停时保留播放器。
function VideoPreview({ src, title }: { src: string; title: string }) {
  const [active, setActive] = useState(false)
  const [failed, setFailed] = useState(false)
  const poster = failed ? undefined : previewUrl(src, "video/snapshot,t_0,f_jpg,w_384")
  if (active) {
    return (
      <video src={src} poster={poster} controls autoPlay playsInline
        className="nodrag nowheel block w-full" onEnded={() => setActive(false)} />
    )
  }
  return (
    <div className="relative">
      {poster ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={poster} alt={title} draggable={false} onError={() => setFailed(true)}
          className="block w-full object-contain" style={{ aspectRatio: "auto 16 / 9" }} />
      ) : <div className="aspect-video bg-muted" />}
      <button type="button" aria-label="播放视频" onClick={() => setActive(true)}
        className="nodrag absolute left-1/2 top-1/2 grid size-12 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-foreground/80 text-background shadow-md hover:bg-foreground">
        <Play className="size-5 fill-current" />
      </button>
    </div>
  )
}

/// 仅挂载靠近视口的媒体。父节点以素材 URL 为 key，换图时重置加载和播放状态。
export const MediaPreview = memo(function MediaPreview({ kind, src, title, width, height, imageRef }: {
  kind: "image" | "video" | "audio"
  src: string
  title: string
  width?: number
  height?: number
  imageRef: RefObject<HTMLImageElement | null>
}) {
  const { ref, near } = useNearCanvas()
  const ratio = width && height ? `${width} / ${height}` : "16 / 9"
  return (
    <div ref={ref}>
      {kind === "audio" ? (
        <div className="p-2">
          {near ? <audio src={src} controls preload="none" className="nodrag w-full" /> : <div className="h-[54px]" />}
        </div>
      ) : !near ? (
        <div className="bg-muted" style={{ aspectRatio: ratio }} />
      ) : kind === "video" ? (
        <VideoPreview src={src} title={title} />
      ) : (
        <PreviewImage src={src} alt={title} width={768} ratio={ratio} imageRef={imageRef} className="block w-full object-contain" />
      )}
    </div>
  )
})
