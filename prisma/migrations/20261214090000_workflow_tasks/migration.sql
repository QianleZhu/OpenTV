CREATE TABLE "workflow_task" (
  "id" TEXT PRIMARY KEY, "projectId" TEXT NOT NULL, "episodeId" TEXT NOT NULL REFERENCES "episode"("id") ON DELETE CASCADE,
  "userId" TEXT NOT NULL, "type" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'queued',
  "toolCallId" TEXT, "parentTaskId" TEXT, "targetId" TEXT, "providerTaskId" TEXT,
  "input" JSONB NOT NULL, "result" JSONB, "progress" JSONB, "error" TEXT,
  "attempt" INTEGER NOT NULL DEFAULT 0, "startedAt" TIMESTAMP(3), "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "workflow_task_episodeId_toolCallId_key" ON "workflow_task"("episodeId","toolCallId");
CREATE INDEX "workflow_task_episodeId_createdAt_idx" ON "workflow_task"("episodeId","createdAt");
CREATE INDEX "workflow_task_parentTaskId_idx" ON "workflow_task"("parentTaskId");
