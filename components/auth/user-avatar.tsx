"use client"

import Image, { type ImageProps } from "next/image"
import { useState } from "react"

const FALLBACK_AVATAR = "/placeholder-user.jpg"

type UserAvatarProps = Omit<
  ImageProps,
  "src" | "alt" | "onError" | "unoptimized"
> & {
  src?: string | null
  alt: string
}

export function UserAvatar({ src, alt, ...props }: UserAvatarProps) {
  const requestedSrc = src || FALLBACK_AVATAR
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const displaySrc = failedSrc === requestedSrc ? FALLBACK_AVATAR : requestedSrc

  return (
    <Image
      {...props}
      src={displaySrc}
      alt={alt}
      unoptimized
      onError={() => setFailedSrc(requestedSrc)}
    />
  )
}
