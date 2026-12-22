-- 允许签发不绑定单个项目的用户级访问令牌，按用户组织成员关系访问任意项目。
ALTER TABLE "canvas_access_token" ALTER COLUMN "projectId" DROP NOT NULL;
CREATE INDEX "canvas_access_token_userId_idx" ON "canvas_access_token"("userId");
