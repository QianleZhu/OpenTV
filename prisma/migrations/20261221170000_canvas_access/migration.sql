ALTER TABLE "canvas_command_receipt" ADD COLUMN "result" JSONB;
CREATE TABLE "canvas_access_token" (
  "id" TEXT PRIMARY KEY,
  "projectId" TEXT NOT NULL REFERENCES "project"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL,
  "scopes" TEXT[] NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "canvas_access_token_projectId_userId_idx" ON "canvas_access_token"("projectId", "userId");
