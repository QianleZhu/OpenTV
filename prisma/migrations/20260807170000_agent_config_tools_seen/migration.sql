-- 记下「保存配置那一刻工具目录里有哪些」。
--
-- tools 存的是**已启用**的工具名。于是每加一个新工具,所有老配置都不含它 ——
-- 规整时被当成「用户关掉了」,表现成新功能凭空消失(self_check 上线时就这样了一次)。
-- 有了 toolsSeen 才分得清「主动关掉」和「那时候还没这个工具」。
--
-- 不回填:老行 toolsSeen 为 NULL,normalizeAgentConfig 会退化成
-- 「把当时启用的当作当时见过的」,新工具照样默认开。

ALTER TABLE "agent_config" ADD COLUMN "toolsSeen" JSONB;
