import { betterAuth } from "better-auth"
import { prismaAdapter } from "better-auth/adapters/prisma"
import { organization, emailOTP } from "better-auth/plugins"
import { nextCookies } from "better-auth/next-js"
import { prisma } from "./db"
import { sendOtpEmail } from "./email"
import { redisSecondaryStorage } from "./redis"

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

// 从注册时填写的英文名生成唯一 handle。
// 规则：小写 → 空格转 _ → 去除非字母数字下划线 → 若冲突追加数字后缀。
async function allocateHandle(name: string, email: string, userId: string): Promise<string> {
  const fromName = name
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_]/g, "")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_")

  const emailPrefix = (email.split("@")[0] || "")
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "")

  const base = fromName || emailPrefix || `user_${userId.slice(0, 6)}`

  // 找一个数据库里没有的 handle
  let candidate = base
  let suffix = 1
  while (await prisma.user.findFirst({ where: { handle: candidate } })) {
    candidate = `${base}_${suffix++}`
  }
  return candidate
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
    },
  },

  emailAndPassword: {
    enabled: true,
    // 注册必须通过邮箱验证码：未验证邮箱不能登录（配合 emailOTP sendVerificationOnSignUp）
    requireEmailVerification: true,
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
      handle: { type: "string", required: false },
      bio: { type: "string", required: false },
    },
  },

  // 注册即自动建「个人组织」（type=personal），本人为 owner —— 个人计费/审计挂这层
  databaseHooks: {
    user: {
      create: {
        after: async (user) => {
          // ── 1. 生成 handle（注册名必须为英文，空格转 _）──────────────────
          const handle = await allocateHandle(user.name, user.email, user.id)
          await prisma.user.update({ where: { id: user.id }, data: { handle } })

          // ── 2. 自动建个人组织 ────────────────────────────────────────────
          const emailPrefix =
            (user.email.split("@")[0] || "user")
              .toLowerCase()
              .replace(/[^a-z0-9]/g, "") || "user"
          const orgSlug = `${emailPrefix}-${user.id.slice(0, 6)}`
          await prisma.organization.create({
            data: {
              name: `${user.name || emailPrefix} 的空间`,
              slug: orgSlug,
              type: "personal",
              members: { create: { userId: user.id, role: "owner" } },
            },
          })
        },
      },
    },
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
