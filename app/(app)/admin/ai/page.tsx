import { PlatformAiCard } from "@/components/app/platform-ai-card"

/// 平台 AI 密钥。**全站一把** —— 所有人的生成都用它,费用由平台承担,
/// 用户侧扣的是积分。权限由 app/(app)/admin/layout.tsx 统一把关。
export default function AdminAiPage() {
  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6">
        <h2 className="font-heading text-3xl font-semibold tracking-tight text-ink">AI 服务</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          全站只有这一把密钥,所有人的写剧本、排分镜、生图、生视频都用它。
          费用记在平台账上,用户侧按积分扣费(定价在「定价」页调)。
        </p>
      </div>

      <PlatformAiCard />

      <section className="mt-5 rounded-xl border border-border bg-card p-6 shadow-sm">
        <h3 className="font-heading text-lg font-semibold tracking-tight text-ink">注意</h3>
        <ul className="mt-3 space-y-2 text-sm leading-relaxed text-muted-foreground">
          <li>
            · <span className="text-ink">删掉密钥 = 全站都不能生成</span>。
            所有生成请求会收到「平台还没有配置 AI 服务密钥」。
          </li>
          <li>
            · 改完<span className="text-ink">立即生效</span>,不用重新部署 ——
            这也是它存数据库而不是 .env 的原因(key 会轮换)。
          </li>
          <li>
            · 密钥加密后落库,页面只显示尾 4 位。<span className="text-ink">明文不会再回显</span>,
            也不进日志。
          </li>
          <li>
            · 换密钥前建议先点「测试连通」—— 格式对不代表有效(过期、额度耗尽、
            模型无权限都只有真调用时才知道)。
          </li>
        </ul>
      </section>
    </div>
  )
}
