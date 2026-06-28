import { betterAuth } from "better-auth"
import { prismaAdapter } from "better-auth/adapters/prisma"
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api"
import { organization, emailOTP } from "better-auth/plugins"
import { nextCookies } from "better-auth/next-js"
import {
  bioSchema,
  displayNameSchema,
  emailRateLimitKey,
  isEmailOtpSendPath,
  isUrlWithinPrefix,
} from "./auth-security"
import { prisma } from "./db"
import { sendOtpEmail } from "./email"
import { redisSecondaryStorage } from "./redis"
import { publicUrl } from "./storage/url"
import {
  provisionPersonalUserWithRollback,
  type ProvisioningDatabase,
} from "./user-provisioning"

function otpLabel(type: string) {
  return type === "sign-in"
    ? "登录"
    : type === "email-verification"
      ? "邮箱验证"
      : "重置密码"
}

// 仅在配置了 client id 时才启用对应社交登录（P2 填真实值）
const socialProviders: Record<string, { clientId: string; clientSecret: string }> =
  {}
if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  socialProviders.google = {
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  }
}
if (process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET) {
  socialProviders.github = {
    clientId: process.env.GITHUB_CLIENT_ID,
    clientSecret: process.env.GITHUB_CLIENT_SECRET,
  }
}

function invalidProfileField(message: string) {
  return APIError.fromStatus("BAD_REQUEST", { message })
}

function normalizedName(value: unknown) {
  const result = displayNameSchema.safeParse(value)
  if (!result.success) throw invalidProfileField(result.error.issues[0]?.message ?? "昵称格式不正确")
  return result.data
}

function normalizedBio(value: unknown) {
  const result = bioSchema.safeParse(value)
  if (!result.success) throw invalidProfileField(result.error.issues[0]?.message ?? "简介格式不正确")
  return result.data
}

export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: "postgresql" }),

  // Redis 作为二级存储：限流计数、会话缓存都走 Redis，多实例安全
  secondaryStorage: redisSecondaryStorage,

  // 服务端限流（真正的防爆破，强制开启，不只靠前端倒计时）
  rateLimit: {
    enabled: true,
    window: 60,
    max: 60, // 每 IP 每 60s 默认上限
    customRules: {
      "/email-otp/send-verification-otp": { window: 60, max: 1 }, // 发码：60s 仅 1 次
      "/sign-in/email-otp": { window: 60, max: 5 }, // 验证码登录尝试
      "/email-otp/verify-email": { window: 60, max: 5 }, // 邮箱验证尝试
      "/sign-up/email": { window: 300, max: 5 }, // 5 分钟内最多注册 5 次
      "/sign-in/email": { window: 300, max: 10 }, // 5 分钟内最多密码登录 10 次
      "/change-password": { window: 300, max: 5 }, // 已登录用户修改密码尝试
    },
  },

  emailAndPassword: {
    enabled: true,
    // 注册必须通过邮箱验证码：未验证邮箱不能登录（配合 emailOTP sendVerificationOnSignUp）
    requireEmailVerification: true,
    revokeSessionsOnPasswordReset: true,
  },

  socialProviders,

  // 多 provider 互绑：同一已验证邮箱自动合并到同一 user
  account: {
    accountLinking: {
      enabled: true,
      trustedProviders: ["google", "github"],
    },
  },

  user: {
    additionalFields: {
      handle: { type: "string", required: false, input: false },
      bio: {
        type: "string",
        required: false,
        validator: { input: bioSchema },
      },
    },
  },

  // 注册即自动建个人组织；事务和 upsert 保证重试时不会留下半成品。
  databaseHooks: {
    user: {
      create: {
        before: async (user) => ({
          data: { ...user, name: normalizedName(user.name) },
        }),
        after: async (user) => {
          await provisionPersonalUserWithRollback(
            user,
            prisma as unknown as ProvisioningDatabase,
          )
        },
      },
      update: {
        before: async (user) => ({
          data: {
            ...user,
            ...(user.name !== undefined && { name: normalizedName(user.name) }),
            ...(user.bio !== undefined && { bio: normalizedBio(user.bio) }),
          },
        }),
      },
    },
  },

  hooks: {
    before: createAuthMiddleware(async (context) => {
      if (isEmailOtpSendPath(context.path)) {
        const email =
          context.body && typeof context.body === "object" && "email" in context.body
            ? context.body.email
            : undefined
        if (typeof email === "string") {
          const count = await redisSecondaryStorage.increment(
            emailRateLimitKey(email),
            60,
          )
          if (count > 1) {
            throw APIError.fromStatus("TOO_MANY_REQUESTS", {
              message: "验证码发送过于频繁，请 60 秒后再试",
            })
          }
        }
      }

      if (context.path !== "/update-user") return
      if (!context.body || typeof context.body !== "object") {
        throw invalidProfileField("资料格式不正确")
      }

      const body = context.body as Record<string, unknown>
      const allowedFields = new Set(["name", "image", "bio"])
      if (Object.keys(body).some((field) => !allowedFields.has(field))) {
        throw invalidProfileField("包含不允许修改的资料字段")
      }
      if (body.name !== undefined) body.name = normalizedName(body.name)
      if (body.bio !== undefined) body.bio = normalizedBio(body.bio)

      if (body.image !== undefined && body.image !== null) {
        const session = await getSessionFromCtx(context)
        if (!session?.user) {
          throw APIError.fromStatus("UNAUTHORIZED", { message: "请先登录" })
        }
        const avatarPrefix = publicUrl(`avatars/${session.user.id}/`)
        if (
          typeof body.image !== "string" ||
          !isUrlWithinPrefix(body.image, avatarPrefix)
        ) {
          throw invalidProfileField("头像地址不属于当前用户")
        }
      }
    }),
  },

  plugins: [
    emailOTP({
      // 密码注册后也发一封验证码邮件
      sendVerificationOnSignUp: true,
      otpLength: 6,
      expiresIn: 600, // 10 分钟
      allowedAttempts: 3, // 验证码最多试 3 次，超出作废，防止暴力猜码
      async sendVerificationOTP({ email, otp, type }) {
        await sendOtpEmail(email, otp, otpLabel(type))
      },
    }),
    organization(),
    nextCookies(),
  ],
})
