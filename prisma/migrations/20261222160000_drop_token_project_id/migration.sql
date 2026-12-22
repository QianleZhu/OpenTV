-- 先作废旧版单项目令牌，避免移除 projectId 列后被静默提权为用户级令牌。
DELETE FROM "canvas_access_token" WHERE "projectId" IS NOT NULL;
DROP INDEX IF EXISTS "canvas_access_token_projectId_userId_idx";
ALTER TABLE "canvas_access_token" DROP CONSTRAINT IF EXISTS "canvas_access_token_projectId_fkey";
ALTER TABLE "canvas_access_token" DROP COLUMN "projectId";
