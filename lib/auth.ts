import { betterAuth } from "better-auth"
import { prismaAdapter } from "better-auth/adapters/prisma"
import { organization, emailOTP } from "better-auth/plugins"
import { nextCookies } from "better-auth/next-js"
import { prisma } from "./db"

// 发送邮箱验证码。未配置 RESEND_API_KEY 时（开发环境）打印到控制台。
async function sendOTP(email: string, otp: string, type: string) {
  const label =
    type === "sign-in"
      ? "登录"
      : type === "email-verification"
        ? "邮箱验证"
        : "重置密码"
  if (!process.env.RESEND_API_KEY) {
    console.log(
      `\n┌─ Inspira 邮箱验证码 · ${label} ────────────\n│  ${email}\n│  验证码：${otp}\n│  （未配置 RESEND_API_KEY，开发环境打印到控制台）\n└──────────────────────────────────────\n`,
    )
    return
  }
  // TODO(P1+): 配置 RESEND_API_KEY 后用 Resend 真实发送
  console.log(`[Resend 待接入] ${label} ${email} -> ${otp}`)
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

export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: "postgresql" }),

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
    },
  },

  // 注册即自动建「个人组织」（type=personal），本人为 owner —— 个人计费/审计挂这层
  databaseHooks: {
    user: {
      create: {
        after: async (user) => {
          const base =
            (user.email.split("@")[0] || "user")
              .toLowerCase()
              .replace(/[^a-z0-9]/g, "") || "user"
          const slug = `${base}-${user.id.slice(0, 6)}`
          await prisma.organization.create({
            data: {
              name: `${user.name || base} 的空间`,
              slug,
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
      async sendVerificationOTP({ email, otp, type }) {
        await sendOTP(email, otp, type)
      },
    }),
    organization(),
    nextCookies(),
  ],
})
