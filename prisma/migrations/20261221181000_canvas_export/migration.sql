ALTER TABLE "episode_export_job"
  ALTER COLUMN "episodeId" DROP NOT NULL,
  ADD COLUMN "canvasProjectId" TEXT,
  ADD COLUMN "canvasNodeId" TEXT,
  ADD CONSTRAINT "canvas_edit_export_fk" FOREIGN KEY ("canvasProjectId", "canvasNodeId")
    REFERENCES "canvas_edit"("projectId", "nodeId") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "export_owner" CHECK (
    ("episodeId" IS NOT NULL AND "canvasProjectId" IS NULL AND "canvasNodeId" IS NULL)
    OR ("episodeId" IS NULL AND "canvasProjectId" IS NOT NULL AND "canvasNodeId" IS NOT NULL)
  );
CREATE INDEX "episode_export_job_canvasProjectId_canvasNodeId_createdAt_idx"
  ON "episode_export_job"("canvasProjectId", "canvasNodeId", "createdAt");
