-- 导出固定剪辑版本；连接重启后仍可以查询和重试。
CREATE TABLE "episode_export_job" (
    "id" TEXT NOT NULL,
    "episodeId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "storageKey" TEXT,
    "error" TEXT,
    "startedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "episode_export_job_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "episode_export_job_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "episode"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "episode_export_job_episodeId_createdAt_idx" ON "episode_export_job"("episodeId", "createdAt");
CREATE INDEX "episode_export_job_status_createdAt_idx" ON "episode_export_job"("status", "createdAt");
-- 本地和线上即使短暂重叠启动两个进程，也只领取一条正在运行的导出。
CREATE UNIQUE INDEX "episode_export_job_single_running" ON "episode_export_job"("status") WHERE "status" = 'running';
