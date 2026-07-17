-- Agent 配置改为「每人每项目一份」:去掉 projectId 单列唯一,新增 userId,并建 (projectId, userId) 复合唯一。
-- agent_config 表此前无正式使用(仅测试行,已清空),ADD COLUMN NOT NULL 安全。

-- DropIndex
DROP INDEX "agent_config_projectId_key";

-- AlterTable
ALTER TABLE "agent_config" ADD COLUMN "userId" TEXT NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "agent_config_projectId_userId_key" ON "agent_config"("projectId", "userId");
