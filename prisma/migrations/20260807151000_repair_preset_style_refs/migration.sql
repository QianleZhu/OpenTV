-- 收拾上一条迁移暴露出来的烂摊子。
--
-- ensureOrgPresets 的并发种入不只种出了两套技巧,**还种出了两个同名预置风格**。
-- 上一条迁移按「留最早那条技巧」去重时,第二个风格的 composeSkillIds 就指向了
-- 被删掉的那条 —— 引用悬空。本地实测:两个「电影感写实」,一个引用完好、一个悬空。
--
-- 这里做两件事:删掉重复的预置风格,再把幸存风格里悬空的引用接回去。

-- 1) 同一工作区同名的预置风格只留最早那条
DELETE FROM "style" a
USING "style" b
WHERE a."organizationId" = b."organizationId"
  AND a."name" = b."name"
  AND a."source" = 'preset'
  AND b."source" = 'preset'
  AND a."deletedAt" IS NULL
  AND b."deletedAt" IS NULL
  AND (a."createdAt" > b."createdAt"
       OR (a."createdAt" = b."createdAt" AND a."id" > b."id"));

-- 2) 幸存的预置风格里,把指不到活技巧的 composeSkillIds 接回本工作区的预置 compose 技巧。
--    (ensureOrgPresets 本来就是捆这一条,只是它的兜底逻辑只处理「空数组」,
--     不处理「指向已删行」——代码那边一并改了。)
UPDATE "style" s
SET "composeSkillIds" = ARRAY[(
      SELECT ps."id" FROM "prompt_skill" ps
      WHERE ps."organizationId" = s."organizationId"
        AND ps."source" = 'preset'
        AND ps."category" = 'compose'
        AND ps."deletedAt" IS NULL
      ORDER BY ps."createdAt" ASC
      LIMIT 1
    )]
WHERE s."source" = 'preset'
  AND s."deletedAt" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "prompt_skill" ps
    WHERE ps."id" = ANY(s."composeSkillIds") AND ps."deletedAt" IS NULL
  )
  AND EXISTS (
    SELECT 1 FROM "prompt_skill" ps
    WHERE ps."organizationId" = s."organizationId"
      AND ps."source" = 'preset'
      AND ps."category" = 'compose'
      AND ps."deletedAt" IS NULL
  );
