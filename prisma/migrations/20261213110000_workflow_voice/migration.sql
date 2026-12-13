-- 节目共享旁白音色，既有节目使用供应商默认音色。
ALTER TABLE "workflow" ADD COLUMN "narrationVoice" TEXT NOT NULL DEFAULT '';
