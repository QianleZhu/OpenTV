"use client"

import { memo, useEffect, useRef, useState, type RefObject } from "react"
import { useStoreApi } from "@xyflow/react"
import { observeMedia } from "./media-pool"
import { Play } from "lucide-react"

/// 只处理已验证的公开 OSS 直链，签名地址和其他来源使用原始资源。
function previewUrl(src: string, operation: string) {
  if (!/^https:\/\/[^/]+\.oss-[\w-]+\.aliyuncs\.com\/[^?#]+$/i.test(src)) return
  return `${src}?x-oss-process=${operation}`
}

/// 预览加载失败时回到源图，拖拽引用和生成参数始终使用原地址。
export function PreviewImage({ src, alt, className, imageRef, ratio, width = 128 }: {
  src: string
  alt: string
  className: string
  imageRef?: RefObject<HTMLImageElement | null>
  ratio?: string
  width?: number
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

// 每张画布保留一路播放器，切换预览时释放上一个解码器。
const activePlayers = new WeakMap<Element, () => void>()

/// 封面失败依然可以播放。播放结束释放原生控件，暂停时保留播放器。
function VideoPreview({ src, title, visible, progressRef }: {
  src: string
  title: string
  visible: boolean
  progressRef: RefObject<number>
}) {
  const player = useRef<HTMLVideoElement>(null)
  const [active, setActive] = useState(false)
  const [failed, setFailed] = useState(false)
  const poster = failed ? undefined : previewUrl(src, "video/snapshot,t_0,f_jpg,w_384")
  useEffect(() => {
    const video = player.current
    const root = video?.closest(".react-flow")
    if (!active || !video || !root) return
    // 先保存播放位置，再切换到封面。
    const release = () => {
      progressRef.current = video.currentTime
      video.pause()
      setActive(false)
    }
    activePlayers.get(root)?.()
    activePlayers.set(root, release)
    return () => {
      if (activePlayers.get(root) === release) activePlayers.delete(root)
    }
  }, [active, progressRef])
  // 离屏立即暂停，短时间返回可继续播放，长时间离屏则回到封面。
  useEffect(() => {
    if (!active || visible) return
    player.current?.pause()
    const timer = setTimeout(() => setActive(false), 15000)
    return () => clearTimeout(timer)
  }, [active, visible])
  if (active) {
    return (
      <video ref={player} src={src} poster={poster} controls autoPlay playsInline
        data-canvas-player
        onLoadedMetadata={event => {
          if (progressRef.current > 0) event.currentTarget.currentTime = progressRef.current
        }}
        onTimeUpdate={event => { progressRef.current = event.currentTarget.currentTime }}
        onPlay={event => { if (!visible) event.currentTarget.pause() }}
        className="nodrag nowheel block w-full" onEnded={() => { progressRef.current = 0; setActive(false) }} />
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
export const MediaPreview = memo(function MediaPreview({ kind, src, title, width, height, imageRef, selected }: {
  kind: "image" | "video" | "audio"
  src: string
  title: string
  width?: number
  selected?: boolean
  height?: number
  imageRef: RefObject<HTMLImageElement | null>
}) {
  const ref = useRef<HTMLDivElement>(null)
  const flow = useStoreApi()
  const progressRef = useRef(0)
  const [size, setSize] = useState(0)
  const [visible, setVisible] = useState(false)
  const near = size > 0
  // 仅 OSS 公开图片可以按像素分档，其余媒体沿用原地址。
  useEffect(() => {
    if (!ref.current) return
    return observeMedia(ref.current, flow, {
      ratio: width && height ? width / height : 16 / 9,
      selected: Boolean(selected),
      resize: kind === "image" && Boolean(previewUrl(src, "image")),
      // 音频离屏仍可收听，保留首次加载后的播放器。
      update: next => {
        if (next || kind !== "audio") setSize(next)
      },
      visibility: next => {
        if (kind === "video") setVisible(next)
      },
    })
  }, [flow, width, height, selected, kind, src])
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
        <VideoPreview src={src} title={title} visible={visible} progressRef={progressRef} />
      ) : (
        <PreviewImage src={src} alt={title} width={size} ratio={ratio} imageRef={imageRef} className="block w-full object-contain" />
      )}
    </div>
  )
})
