-- 节目级文字模型:对话 Agent 与管线所有 LLM 调用共用(一档节目一个脑子)。
-- 空 = 注册表默认。起因:默认模型 gpt-5.1-chat 在部分 key 分组不可用,必须允许用户自选。
ALTER TABLE "workflow" ADD COLUMN "chatModel" TEXT NOT NULL DEFAULT '';
