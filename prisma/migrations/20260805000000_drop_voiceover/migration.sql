-- AI 配音模块整体下线(2026-08-04 用户决定):节奏拖沓 + 偶发台词重复,
-- 产品路线改为「导出素材包(插画+台词+SRT)→ 剪映配音」。
-- 相关代码(管线 voiceover 节点 / TTS / 音色表 / 重配路由 / UI)已删,这两列一起清。
ALTER TABLE "workflow" DROP COLUMN "voice";
ALTER TABLE "workflow" DROP COLUMN "autoVoiceover";
