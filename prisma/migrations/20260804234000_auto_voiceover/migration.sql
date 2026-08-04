-- AI 配音开关。false = 制作管线跳过配音步:用户对 AI 配音节奏不满意(拖沓/偶发台词重复),
-- 走「导出素材包 → 剪映自己配音」的路线,画面与台词由我们产,声音与节奏由人控。
ALTER TABLE "workflow" ADD COLUMN "autoVoiceover" BOOLEAN NOT NULL DEFAULT true;
