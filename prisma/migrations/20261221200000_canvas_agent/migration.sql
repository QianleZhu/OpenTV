CREATE TABLE "canvas_agent_run" (
 "id" TEXT PRIMARY KEY, "sessionId" TEXT NOT NULL REFERENCES "chat_session"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "userId" TEXT NOT NULL, "mode" TEXT NOT NULL, "scope" TEXT NOT NULL, "refs" TEXT[] NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'running', "pending" JSONB,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "canvas_agent_run_sessionId_createdAt_idx" ON "canvas_agent_run"("sessionId","createdAt");
CREATE UNIQUE INDEX "canvas_agent_run_active" ON "canvas_agent_run"("sessionId")
 WHERE "status" IN ('running','waiting_question','waiting_approval');
