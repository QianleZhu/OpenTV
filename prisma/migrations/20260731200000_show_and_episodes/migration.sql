-- 生产形态重新分层:工作流项目 = 一档节目(多集),不再是「一个项目一支视频」。
--
--   workflow 表  原来存「唯一那份视频文档」→ 改存**节目级设定**(跨集共享)
--   episode 表   新增,每一集一行(视频文档在这里)
--   episode_message 新增,某一集的 Agent 对话(「切会话」= 「切集」,不再有 session 概念)
--
-- 数据迁移不能丢东西:已有 workflow.doc 里既有内容(scenes)又有设定(aspect/style/voice/
-- characters),要拆开——内容进第一集,设定留在 workflow。

-- ── 1. 新表 ──────────────────────────────────────────────
CREATE TABLE "episode" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "doc" JSONB NOT NULL,
    "docVersion" INTEGER NOT NULL DEFAULT 2,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "episode_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "episode_projectId_order_idx" ON "episode"("projectId", "order");
ALTER TABLE "episode" ADD CONSTRAINT "episode_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "episode_message" (
    "id" TEXT NOT NULL,
    "episodeId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "parts" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "episode_message_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "episode_message_episodeId_createdAt_idx" ON "episode_message"("episodeId", "createdAt");
ALTER TABLE "episode_message" ADD CONSTRAINT "episode_message_episodeId_fkey"
    FOREIGN KEY ("episodeId") REFERENCES "episode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── 2. workflow 加节目设定列 ─────────────────────────────
ALTER TABLE "workflow" ADD COLUMN "typeId"       TEXT  NOT NULL DEFAULT 'story';
ALTER TABLE "workflow" ADD COLUMN "aspect"       TEXT  NOT NULL DEFAULT '16:9';
ALTER TABLE "workflow" ADD COLUMN "style"        TEXT  NOT NULL DEFAULT 'webtoon';
ALTER TABLE "workflow" ADD COLUMN "voice"        TEXT  NOT NULL DEFAULT '';
ALTER TABLE "workflow" ADD COLUMN "hookTemplate" TEXT  NOT NULL DEFAULT '';
ALTER TABLE "workflow" ADD COLUMN "characters"   JSONB NOT NULL DEFAULT '[]'::jsonb;

-- ── 3. 把已有 doc 拆开 ───────────────────────────────────
-- 3a. 内容 → 第一集。gen_random_uuid() 来自 pgcrypto/pg13+ 内置,建表用的 cuid 是应用层生成的,
--     这里只要一个唯一字符串即可,不必长得像 cuid。
INSERT INTO "episode" ("id", "projectId", "order", "title", "doc", "docVersion", "createdAt", "updatedAt")
SELECT
    'ep_' || replace(gen_random_uuid()::text, '-', ''),
    w."projectId",
    1,
    COALESCE(NULLIF(w."doc" ->> 'title', ''), '第 1 集'),
    -- 从文档里摘掉已经上移到节目设定的字段,避免两处各存一份而后互相矛盾
    (w."doc" - 'aspect' - 'style' - 'voice' - 'characters'),
    COALESCE((w."doc" ->> 'version')::int, 2),
    w."createdAt",
    w."updatedAt"
FROM "workflow" w
WHERE w."doc" IS NOT NULL;

-- 3b. 设定 → 留在 workflow(取原文档里的值,没有就用默认)
UPDATE "workflow" w SET
    "aspect"     = COALESCE(NULLIF(w."doc" ->> 'aspect', ''), '16:9'),
    "style"      = COALESCE(NULLIF(w."doc" ->> 'style',  ''), 'webtoon'),
    "voice"      = COALESCE(w."doc" ->> 'voice', ''),
    "characters" = COALESCE(w."doc" -> 'characters', '[]'::jsonb)
WHERE w."doc" IS NOT NULL;

-- ── 4. 拆完了,workflow 不再持有文档 ──────────────────────
ALTER TABLE "workflow" DROP COLUMN "doc";
ALTER TABLE "workflow" DROP COLUMN "docVersion";
