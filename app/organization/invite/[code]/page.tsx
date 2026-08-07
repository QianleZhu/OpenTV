// 公开的邀请落地页 —— **故意放在 (app) 路由组之外**:
// (app)/layout.tsx 会 requireSession(),放进去的话未登录访客会被直接踢到登录页,
// 连「谁邀请我进哪个工作区」都看不到。这里未登录也能看,点「接受邀请」才要求登录。

import Link from "next/link"
import { notFound } from "next/navigation"
import { headers } from "next/headers"
import { Building2 } from "lucide-react"
import { auth } from "@/lib/auth"
import { UserAvatar } from "@/components/auth/user-avatar"
import { peekInviteLink } from "@/lib/organization/invite-links"
import { ROLE_META } from "@/lib/organization/roles"
import { AcceptInviteButton } from "./accept-button"

export const dynamic = "force-dynamic"

export default async function InvitePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const [invite, session] = await Promise.all([
    peekInviteLink(code),
    auth.api.getSession({ headers: await headers() }),
  ])
  if (!invite) notFound()

  const roleLabel = ROLE_META[invite.role].label

  return (
    <main className="grid min-h-dvh place-items-center bg-paper px-6 py-16">
      <div className="w-full max-w-md">
        <Link href="/" className="mb-8 block text-center font-heading text-lg font-semibold tracking-tight text-ink">
          OpenTV
        </Link>

        <div className="rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
          {/* 邀请人的脸 + 工作区徽标叠角:一眼看清「谁」邀我进「哪」。
              UserAvatar 自带回落——没配头像、或图挂了都落到默认头像 */}
          <div className="relative mx-auto h-16 w-16">
            <UserAvatar
              src={invite.inviterImage}
              alt={invite.inviterName || "邀请人"}
              width={64}
              height={64}
              className="h-16 w-16 rounded-full border border-border object-cover"
            />
            <span className="absolute -bottom-0.5 -right-0.5 grid h-6 w-6 place-items-center rounded-full border-2 border-card bg-muted">
              <Building2 className="h-3 w-3 text-muted-foreground" />
            </span>
          </div>

          <h1 className="mt-5 font-heading text-2xl font-semibold tracking-tight text-ink">
            加入「{invite.organization.name}」
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {invite.inviterName ? (
              <>
                <strong className="font-medium text-ink">{invite.inviterName}</strong> 邀请你
              </>
            ) : (
              "你被邀请"
            )}
            以<strong className="font-medium text-ink">{roleLabel}</strong>
            身份加入这个工作区。加入后你可以使用其中的全部项目、素材与技巧库。
          </p>

          {invite.active ? (
            <AcceptInviteButton code={invite.code} signedIn={!!session} />
          ) : (
            <div className="mt-6 rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
              {/* 失效原因由 linkStatus 统一给出,别在这儿再写一份措辞 */}
              {invite.reason ?? "这条邀请链接已失效"}
              <br />
              请向邀请你的人要一条新链接。
            </div>
          )}
        </div>

        {!session && invite.active && (
          <p className="mt-5 text-center text-xs leading-relaxed text-muted-foreground">
            还没有账号？OpenTV 目前是邀请制注册，你需要一个<strong className="font-medium text-ink">注册邀请码</strong>
            才能开通账号；这条链接负责的是「加入哪个工作区」。
          </p>
        )}
      </div>
    </main>
  )
}
