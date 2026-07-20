-- AlterTable
ALTER TABLE "agent_config" ADD COLUMN     "enabledSkillIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
