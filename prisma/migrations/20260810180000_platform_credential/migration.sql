-- 平台 AI 密钥:全站一把,管理员在 /admin/ai 配。
-- 存 DB 而不是 .env —— 改 .env 要重新部署,而这把 key 会轮换。
--
-- 注:provider_credential(每人一把)不在这里删。它有真实密文,删表值得单独一次
-- 有意的迁移;代码已经不再读它。

CREATE TABLE "platform_credential" (
    "provider" TEXT NOT NULL,
    "apiKeyCipher" TEXT NOT NULL,
    "apiKeyHint" TEXT NOT NULL DEFAULT '',
    "baseUrl" TEXT,
    "chatBaseUrl" TEXT,
    "chatModel" TEXT,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_credential_pkey" PRIMARY KEY ("provider")
);
