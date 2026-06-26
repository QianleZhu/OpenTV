-- 为各表补充基础字段：
--   user           → bio, deletedAt
--   organization   → updatedAt, deletedAt
--   member         → updatedAt, deletedAt
--   invitation     → createdAt, updatedAt, deletedAt
--   project        → updatedAt, deletedAt
--   project_member → updatedAt, deletedAt
--
-- updatedAt 对已有行用 CURRENT_TIMESTAMP 回填，Prisma 后续通过 @updatedAt 在应用层维护。

-- AlterTable: user
ALTER TABLE "user"
  ADD COLUMN "bio"       TEXT,
  ADD COLUMN "deletedAt" TIMESTAMP(3);

-- AlterTable: organization
ALTER TABLE "organization"
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "deletedAt" TIMESTAMP(3);

-- AlterTable: member
ALTER TABLE "member"
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "deletedAt" TIMESTAMP(3);

-- AlterTable: invitation（补 createdAt + updatedAt + deletedAt）
ALTER TABLE "invitation"
  ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "deletedAt" TIMESTAMP(3);

-- AlterTable: project
ALTER TABLE "project"
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "deletedAt" TIMESTAMP(3);

-- AlterTable: project_member
ALTER TABLE "project_member"
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "deletedAt" TIMESTAMP(3);

-- ─── COMMENT ON 新增字段 ───────────────────────────────────────────────────

COMMENT ON COLUMN "user"."bio"            IS '个人简介，展示在创作者 profile 和作品署名处，可选';
COMMENT ON COLUMN "user"."deletedAt"      IS '软删除时间戳。非 null 表示账号已注销，查询时需过滤 deletedAt IS NULL';

COMMENT ON COLUMN "organization"."updatedAt" IS '组织信息最后更新时间（名称/logo/套餐变更时自动更新）';
COMMENT ON COLUMN "organization"."deletedAt" IS '软删除时间戳。非 null 表示组织已解散，查询时需过滤 deletedAt IS NULL';

COMMENT ON COLUMN "member"."updatedAt"    IS '成员信息最后更新时间（角色变更时自动更新）';
COMMENT ON COLUMN "member"."deletedAt"    IS '软删除时间戳。非 null 表示成员已移出，查询时需过滤 deletedAt IS NULL';

COMMENT ON COLUMN "invitation"."createdAt" IS '邀请创建时间';
COMMENT ON COLUMN "invitation"."updatedAt" IS '邀请状态最后更新时间';
COMMENT ON COLUMN "invitation"."deletedAt" IS '软删除时间戳（撤销邀请时设置，非 null 表示已撤销）';

COMMENT ON COLUMN "project"."updatedAt"   IS '项目信息最后更新时间（名称/状态/风格变更时自动更新）';
COMMENT ON COLUMN "project"."deletedAt"   IS '软删除时间戳。非 null 表示项目已归档删除，查询时需过滤 deletedAt IS NULL';

COMMENT ON COLUMN "project_member"."updatedAt" IS '成员信息最后更新时间（角色变更时自动更新）';
COMMENT ON COLUMN "project_member"."deletedAt" IS '软删除时间戳（移出项目时设置）';
