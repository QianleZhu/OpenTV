-- 资料库从「全局一份」改成「按工作区各存一份」。
--
-- 原设计:内置资料 organizationId = NULL,所有工作区共读同一行。
-- 问题:一旦允许用户编辑内置资料,A 工作区改一句,B 工作区跟着变 —— 不成立。
-- 改成和技巧库同一套模型:每个工作区一份,各改各的。
--
-- 这张表是 2026-08-07 当天建的,还没上过线,所以直接清空重种,不做数据搬迁。

DELETE FROM "knowledge_doc";

DROP INDEX IF EXISTS "knowledge_doc_slug_key";

ALTER TABLE "knowledge_doc" ALTER COLUMN "organizationId" SET NOT NULL;

-- 幂等种入的键;用户自建的资料这一列为 NULL,不受唯一约束影响
ALTER TABLE "knowledge_doc" ADD COLUMN "builtinKey" TEXT;

-- 用户改过内置资料的时间。非 NULL 后后续部署不再覆盖正文 ——
-- 覆盖等于把人家的修改默默抹掉
ALTER TABLE "knowledge_doc" ADD COLUMN "customizedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "knowledge_doc_organizationId_slug_key"
  ON "knowledge_doc"("organizationId", "slug");

CREATE UNIQUE INDEX "knowledge_doc_organizationId_builtinKey_key"
  ON "knowledge_doc"("organizationId", "builtinKey");
