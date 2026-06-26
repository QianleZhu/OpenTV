import { betterAuth } from "better-auth"
import { prismaAdapter } from "better-auth/adapters/prisma"
import { organization } from "better-auth/plugins"
import { nextCookies } from "better-auth/next-js"
import { prisma } from "./db"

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
    // P1：先不强制邮箱验证，邮件发送在后续接入 Resend
    requireEmailVerification: false,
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

  plugins: [organization(), nextCookies()],
})
