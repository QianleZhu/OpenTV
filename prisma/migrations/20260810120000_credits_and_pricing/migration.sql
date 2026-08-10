-- 积分计费:钱包 + 流水 + 线上改价表。
-- 手写 SQL 而不是 migrate dev —— 非交互环境跑不了交互式迁移(见 CLAUDE.md)。

-- 钱包:一人一行,余额是事实源。CHECK 约束是最后一道防线 ——
-- 就算将来有人绕过 store.ts 直接写库,也透支不了。
CREATE TABLE "credit_account" (
    "userId" TEXT NOT NULL,
    "balance" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "credit_account_pkey" PRIMARY KEY ("userId"),
    CONSTRAINT "credit_account_balance_non_negative" CHECK ("balance" >= 0)
);

ALTER TABLE "credit_account"
    ADD CONSTRAINT "credit_account_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 流水:只追加
CREATE TABLE "credit_ledger" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "modelId" TEXT,
    "detail" JSONB,
    "requestId" TEXT,
    "projectId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_ledger_pkey" PRIMARY KEY ("id")
);

-- 幂等键:同一次生成重试不能扣两次。唯一索引是这条保证的落点
CREATE UNIQUE INDEX "credit_ledger_requestId_key" ON "credit_ledger"("requestId");
CREATE INDEX "credit_ledger_userId_createdAt_idx" ON "credit_ledger"("userId", "createdAt");

ALTER TABLE "credit_ledger"
    ADD CONSTRAINT "credit_ledger_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 线上改价
CREATE TABLE "pricing_override" (
    "key" TEXT NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pricing_override_pkey" PRIMARY KEY ("key")
);
