-- 工作流(生产形态)的视频文档,1:1 挂在项目上 —— 与 canvas 表对称。
-- 存的是 Video DSL 的语义层文档(无帧号、无渲染器概念),换渲染器时这张表不用动。
CREATE TABLE "workflow" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "doc" JSONB NOT NULL,
    "docVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workflow_pkey" PRIMARY KEY ("id")
);

-- 1:1:一个项目至多一份工作流文档
CREATE UNIQUE INDEX "workflow_projectId_key" ON "workflow"("projectId");

-- 项目删除时一并清理(与 canvas 一致)
ALTER TABLE "workflow"
    ADD CONSTRAINT "workflow_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
