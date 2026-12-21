CREATE TABLE "canvas_command_receipt" (
  "projectId" TEXT NOT NULL REFERENCES "project"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "commandId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "version" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("projectId", "commandId")
);
CREATE INDEX "canvas_command_receipt_createdAt_idx" ON "canvas_command_receipt"("createdAt");
