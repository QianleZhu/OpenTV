-- 清理废弃的拖拽式 DAG 工作流 + 内容库(生产形态改用 LangGraph + Remotion,不再是节点拖拽)。
-- 见 docs/specs/2026-07-24-canvas-dual-form-architecture.md。
-- 资产库(asset)保留:仅摘掉只服务于旧「提升产物」路径的三列;已存在的 12 条 promoted
-- 资产记录本身不删(媒体仍在 OSS,仍可在资产库查看),只丢弃其运行/内容对象溯源列。

-- Drop workflow / content tables. CASCADE 会一并移除 asset 上指向这些表的外键约束
-- (asset_contentObjectId_fkey / asset_promotedFromRunId_fkey),与具体约束名无关。
DROP TABLE IF EXISTS "run_step" CASCADE;
DROP TABLE IF EXISTS "workflow_run" CASCADE;
DROP TABLE IF EXISTS "workflow_definition" CASCADE;
DROP TABLE IF EXISTS "content_object" CASCADE;

-- Drop the now-orphaned asset lineage columns + index.
DROP INDEX IF EXISTS "asset_contentObjectId_idx";
ALTER TABLE "asset"
  DROP COLUMN IF EXISTS "contentObjectId",
  DROP COLUMN IF EXISTS "promotedFromRunId",
  DROP COLUMN IF EXISTS "promotedFromNodeId";

-- Project.kind 默认改为 canvas(旧 workflow 形态已废弃)。历史行的值保持不变。
ALTER TABLE "project" ALTER COLUMN "kind" SET DEFAULT 'canvas';
