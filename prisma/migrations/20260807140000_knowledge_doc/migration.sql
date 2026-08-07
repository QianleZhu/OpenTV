-- 资料库:给**人**读的手艺资料(视听语言/布光/剪辑/生图质感)。
-- 和 prompt_skill 分工不同 —— 那张表是喂给 LLM 的方法论,这张是创作者自己翻的。
--
-- organizationId 可空:null = 平台内置(随产品出厂、所有工作区可读)。
-- slug 唯一 —— 内置文档靠它做幂等 upsert,重复种入不会长出第二份
-- (ensureOrgPresets 就是因为只靠「先查再插」而在本地种出了两套预置技巧)。

CREATE TABLE "knowledge_doc" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "organizationId" TEXT,
  "title" TEXT NOT NULL,
  "summary" TEXT NOT NULL DEFAULT '',
  "category" TEXT NOT NULL DEFAULT 'general',
  "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "body" TEXT NOT NULL,
  "attribution" TEXT NOT NULL DEFAULT '',
  "source" TEXT NOT NULL DEFAULT 'user',
  "sortOrder" INTEGER NOT NULL DEFAULT 100,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TIMESTAMP(3),

  CONSTRAINT "knowledge_doc_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "knowledge_doc_slug_key" ON "knowledge_doc"("slug");

CREATE INDEX "knowledge_doc_organizationId_category_idx"
  ON "knowledge_doc"("organizationId", "category");

ALTER TABLE "knowledge_doc"
  ADD CONSTRAINT "knowledge_doc_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organization"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
