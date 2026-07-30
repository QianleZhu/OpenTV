-- 上线前清场:project 表去掉从没真正用起来的字段。
--   slug       路由一律用 id,没有任何页面/接口读它(顺带干掉 slug 冲突重试那套逻辑)
--   topic      新建不再问简介
--   cover      预置封面是假图,卡片改用骨架占位
--   status     active/draft/paused 是旧设计,已废弃
--   styleTags  旧设计,已废弃
-- kind 保留:画布 / 工作流两条产品线靠它区分,工作台按它分模块查询。

-- DropIndex
DROP INDEX "project_organizationId_slug_key";

-- AlterTable
ALTER TABLE "project"
  DROP COLUMN "slug",
  DROP COLUMN "topic",
  DROP COLUMN "cover",
  DROP COLUMN "status",
  DROP COLUMN "styleTags";

-- CreateIndex(按形态分模块查询)
CREATE INDEX "project_organizationId_kind_deletedAt_idx" ON "project"("organizationId", "kind", "deletedAt");
