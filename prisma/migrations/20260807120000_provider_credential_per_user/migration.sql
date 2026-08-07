-- AI 服务密钥从「组织级」改成「用户级」。
--
-- 起因:加入别人的工作区共享的是**资产**(项目、技巧库、素材),不是花钱的能力。
-- 密钥留在组织上的话,拉一个人进来就等于把自己的额度交给他刷。
--
-- 归属规则:谁最后填的就是谁的("updatedById" 一直记着这个人)。

-- 1) 先加可空列,回填完再收紧
ALTER TABLE "provider_credential" ADD COLUMN "userId" TEXT;

UPDATE "provider_credential" SET "userId" = "updatedById";

-- 2) 同一个人在多个工作区配过同一家供应商 → 现在归并成一条,留最近改的那条。
--    不做这步的话下面建唯一索引会失败。
DELETE FROM "provider_credential" a
USING "provider_credential" b
WHERE a."userId" = b."userId"
  AND a."provider" = b."provider"
  AND (a."updatedAt" < b."updatedAt"
       OR (a."updatedAt" = b."updatedAt" AND a."id" < b."id"));

-- 3) 找不到主人的行删掉(理论上不该有,但 NOT NULL 之前必须清干净)
DELETE FROM "provider_credential" WHERE "userId" IS NULL;

-- 4) 换约束:去掉组织维度,改成用户维度
DROP INDEX IF EXISTS "provider_credential_organizationId_provider_key";

ALTER TABLE "provider_credential"
  DROP CONSTRAINT IF EXISTS "provider_credential_organizationId_fkey";

ALTER TABLE "provider_credential" DROP COLUMN "organizationId";

-- updatedById 到这一步已经和 userId 完全重复,留着只会让人以为「主人」和「改的人」
-- 可能是两个人。密钥是私人的,不存在别人替你改
ALTER TABLE "provider_credential" DROP COLUMN "updatedById";

ALTER TABLE "provider_credential" ALTER COLUMN "userId" SET NOT NULL;

ALTER TABLE "provider_credential"
  ADD CONSTRAINT "provider_credential_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX "provider_credential_userId_provider_key"
  ON "provider_credential"("userId", "provider");
