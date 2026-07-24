-- PromptSkill 归属:项目级 → 工作区(组织)级。保留现有数据(backfill),不清空。
-- 见 docs/specs/2026-07-24-canvas-dual-form-architecture.md。

-- 1) 先加可空的 organizationId
ALTER TABLE "prompt_skill" ADD COLUMN "organizationId" TEXT;

-- 2) backfill:按各技巧所属项目的组织回填
UPDATE "prompt_skill" ps
SET "organizationId" = p."organizationId"
FROM "project" p
WHERE p."id" = ps."projectId";

-- 3) 丢弃孤儿(其项目已不存在 → org 仍为空)
DELETE FROM "prompt_skill" WHERE "organizationId" IS NULL;

-- 4) 同一工作区内同名技巧去重:保留最新一条,其余软删(避免每项目 seed 一份造成重复)
UPDATE "prompt_skill" a
SET "deletedAt" = NOW()
FROM "prompt_skill" b
WHERE a."organizationId" = b."organizationId"
  AND a."name" = b."name"
  AND a."deletedAt" IS NULL
  AND b."deletedAt" IS NULL
  AND a."id" <> b."id"
  AND (a."updatedAt" < b."updatedAt" OR (a."updatedAt" = b."updatedAt" AND a."id" < b."id"));

-- 5) 收尾:去掉旧的 projectId 约束/索引/列,加上 organizationId 的约束/索引
DROP INDEX IF EXISTS "prompt_skill_projectId_deletedAt_idx";
ALTER TABLE "prompt_skill" DROP CONSTRAINT IF EXISTS "prompt_skill_projectId_fkey";
ALTER TABLE "prompt_skill" DROP COLUMN "projectId";
ALTER TABLE "prompt_skill" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "prompt_skill" ADD CONSTRAINT "prompt_skill_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "prompt_skill_organizationId_deletedAt_idx" ON "prompt_skill"("organizationId", "deletedAt");
