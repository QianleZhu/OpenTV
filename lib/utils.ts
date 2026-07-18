import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/// 用户是否偏好减少动效(仅在客户端 effect 内调用;SSR 安全返回 false)。
/// 用于在 prefers-reduced-motion 时跳过入场/搭建等纯装饰动画。
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  )
}
