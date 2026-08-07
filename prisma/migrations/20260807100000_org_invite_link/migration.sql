-- 组织邀请链接:一条链接、谁拿到谁能用(与 better-auth 那张「发给某邮箱、一次性」的
-- invitation 表并存,语义不同)。链接只能把人加进组织,不能让人注册账号。

CREATE TABLE "org_invite_link" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'member',
    "expiresAt" TIMESTAMP(3),
    "maxUses" INTEGER,
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "org_invite_link_pkey" PRIMARY KEY ("id")
);

-- code 走 URL,必须全局唯一且可快速查找
CREATE UNIQUE INDEX "org_invite_link_code_key" ON "org_invite_link"("code");

-- 管理页按组织列出未撤销的链接
CREATE INDEX "org_invite_link_organizationId_revokedAt_idx" ON "org_invite_link"("organizationId", "revokedAt");

ALTER TABLE "org_invite_link" ADD CONSTRAINT "org_invite_link_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "org_invite_link" ADD CONSTRAINT "org_invite_link_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
