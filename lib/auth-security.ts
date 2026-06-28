import { createHash } from "node:crypto"
import { z } from "zod"

const LOCAL_ORIGIN = "https://local.inspira.invalid"
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, "昵称不能为空")
  .max(50, "昵称不能超过 50 个字符")

export const bioSchema = z
  .string()
  .trim()
  .max(300, "简介不能超过 300 个字符")

export function safeRedirectTarget(
  value: string | null | undefined,
  fallback = "/workspace",
) {
  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    CONTROL_CHARACTERS.test(value)
  ) {
    return fallback
  }

  try {
    const target = new URL(value, LOCAL_ORIGIN)
    if (target.origin !== LOCAL_ORIGIN) return fallback
    return `${target.pathname}${target.search}${target.hash}`
  } catch {
    return fallback
  }
}

export function isUrlWithinPrefix(value: string, prefix: string) {
  try {
    const target = new URL(value)
    const root = new URL(prefix)
    if (/%(?:2f|5c|2e|25)/i.test(target.pathname)) return false
    return (
      target.protocol === root.protocol &&
      target.host === root.host &&
      target.pathname.startsWith(root.pathname)
    )
  } catch {
    return false
  }
}

const EMAIL_OTP_SEND_PATHS = new Set([
  "/email-otp/send-verification-otp",
  "/email-otp/request-password-reset",
])

export function isEmailOtpSendPath(path: string) {
  return EMAIL_OTP_SEND_PATHS.has(path)
}

export function emailRateLimitKey(email: string) {
  const digest = createHash("sha256")
    .update(email.trim().toLowerCase())
    .digest("hex")
  return `otp-email:${digest}`
}
