-- 给内置技巧一个幂等键,并把已经种重复的行清掉。
--
-- 起因:ensureOrgPresets 用「先查再插」判断该不该种预置技巧。两个并发请求
-- 都查到「还没有」,于是都插了一遍 —— 本地那 4 条预置技巧就是这么变成 8 条的
-- (时间戳只差 40 毫秒)。加唯一键,让这件事在数据库层面不可能发生。

ALTER TABLE "prompt_skill" ADD COLUMN "builtinKey" TEXT;

-- 1) 先清掉已经种重复的预置技巧:同一工作区、同名、source=preset 的,只留最早那条。
--    留最早的而不是最新的 —— 早的那条才是被 Style.composeSkillIds 引用着的
--    (风格捆的是先建出来的那个 id)。
DELETE FROM "prompt_skill" a
USING "prompt_skill" b
WHERE a."organizationId" = b."organizationId"
  AND a."name" = b."name"
  AND a."source" = 'preset'
  AND b."source" = 'preset'
  AND a."deletedAt" IS NULL
  AND b."deletedAt" IS NULL
  AND (a."createdAt" > b."createdAt"
       OR (a."createdAt" = b."createdAt" AND a."id" > b."id"));

-- 2) 唯一约束。Postgres 里多个 NULL 互不冲突,所以用户手写的技巧
--    (builtinKey 为 NULL)想建多少条都行,不受影响。
CREATE UNIQUE INDEX "prompt_skill_organizationId_builtinKey_key"
  ON "prompt_skill"("organizationId", "builtinKey");
