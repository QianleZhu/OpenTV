-- 系统提示词的运行时覆盖(平台级)。代码默认值 + 本表覆盖:
-- 管理页改提示词立即生效,不再需要改代码/部署。删除一行 = 恢复代码默认。
CREATE TABLE "prompt_override" (
    "key" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "prompt_override_pkey" PRIMARY KEY ("key")
);
