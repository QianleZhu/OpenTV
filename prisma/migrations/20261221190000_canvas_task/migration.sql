CREATE TABLE "canvas_task" (
 "id" TEXT PRIMARY KEY,
 "projectId" TEXT NOT NULL REFERENCES "project"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "userId" TEXT NOT NULL, "requestId" TEXT NOT NULL, "nodeId" TEXT NOT NULL,
 "type" TEXT NOT NULL, "parentTaskId" TEXT, "input" JSONB NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'queued', "stage" TEXT NOT NULL DEFAULT 'accepted',
 "attempt" INTEGER NOT NULL DEFAULT 1, "providerTaskId" TEXT, "result" JSONB,
 "error" TEXT, "errorCode" TEXT, "nextRetryAt" TIMESTAMP(3), "heartbeatAt" TIMESTAMP(3),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "canvas_task_projectId_userId_requestId_key" ON "canvas_task"("projectId","userId","requestId");
CREATE INDEX "canvas_task_status_nextRetryAt_idx" ON "canvas_task"("status","nextRetryAt");
CREATE INDEX "canvas_task_projectId_nodeId_createdAt_idx" ON "canvas_task"("projectId","nodeId","createdAt");
CREATE UNIQUE INDEX "canvas_task_active_target" ON "canvas_task"("projectId","nodeId","type")
 WHERE "status" IN ('queued','running','retrying','uncertain');
