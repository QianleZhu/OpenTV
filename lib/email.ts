import { Resend } from "resend"

type EmailEnvironment = {
  NODE_ENV?: string
  RESEND_API_KEY?: string
}

export function emailDeliveryMode(
  environment: EmailEnvironment = process.env,
): "resend" | "console" {
  if (environment.RESEND_API_KEY) return "resend"
  if (environment.NODE_ENV === "production") {
    throw new Error("生产环境缺少 RESEND_API_KEY，无法发送验证码邮件")
  }
  return "console"
}

export function otpSubject(label: string) {
  return `Inspira ${label}验证码`
}

// 调用时才读环境变量并构造客户端，避免模块加载早于 .env 生效
function getResend() {
  if (emailDeliveryMode() === "console") return null
  return new Resend(process.env.RESEND_API_KEY)
}
const FROM = () => process.env.EMAIL_FROM || "Inspira <onboarding@resend.dev>"

// 验证码邮件（暖纸 + 朱砂的品牌样式，内联 CSS 以兼容邮件客户端）
function otpHtml(otp: string, label: string) {
  return `<!doctype html><html><body style="margin:0;background:#f3eee2;padding:40px 0;font-family:-apple-system,'Segoe UI',Roboto,'PingFang SC',sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
    <table role="presentation" width="440" cellpadding="0" cellspacing="0" style="background:#fbf8f1;border:1px solid #ddd4c2;border-radius:16px;overflow:hidden;">
      <tr><td style="padding:36px 40px 8px;">
        <div style="font:700 20px Georgia,serif;color:#2c2519;letter-spacing:.04em;">Inspira</div>
        <div style="margin-top:24px;font:600 18px/1.4 -apple-system,'PingFang SC',sans-serif;color:#2c2519;">${label}验证码</div>
        <p style="margin:8px 0 0;font:14px/1.6 -apple-system,'PingFang SC',sans-serif;color:#6b6151;">在 10 分钟内输入下面的验证码以继续。如果不是你本人操作，请忽略本邮件。</p>
      </td></tr>
      <tr><td style="padding:20px 40px 36px;">
        <div style="background:#f3eee2;border:1px solid #ddd4c2;border-radius:12px;padding:20px;text-align:center;">
          <span style="font:700 34px/1 'SF Mono',Menlo,monospace;letter-spacing:.32em;color:#db461c;">${otp}</span>
        </div>
        <p style="margin:24px 0 0;font:12px/1.6 -apple-system,'PingFang SC',sans-serif;color:#9c9484;">想法，是最重要的东西。 · Inspira</p>
      </td></tr>
    </table>
  </td></tr></table>
  </body></html>`
}

// 发送邮箱验证码。未配置 RESEND_API_KEY 时（开发环境）打印到控制台。
export async function sendOtpEmail(email: string, otp: string, label: string) {
  const resend = getResend()
  if (!resend) {
    console.log(
      `\n┌─ Inspira 邮箱验证码 · ${label} ────────────\n│  ${email}\n│  验证码：${otp}\n│  （未配置 RESEND_API_KEY，开发环境打印到控制台）\n└──────────────────────────────────────\n`,
    )
    return
  }
  const { error } = await resend.emails.send({
    from: FROM(),
    to: email,
    subject: otpSubject(label),
    html: otpHtml(otp, label),
  })
  if (error) {
    console.error("[Resend] 验证码邮件发送失败：", error)
    throw new Error(error.message || "验证码邮件发送失败")
  }
}
