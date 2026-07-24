-- CreateTable
CREATE TABLE "storyboard" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "nodeId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "story" TEXT NOT NULL,
    "instruction" TEXT,
    "model" TEXT,
    "stage" INTEGER NOT NULL DEFAULT 1,
    "shots" JSONB,
    "assets" JSONB,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "storyboard_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "storyboard_projectId_idx" ON "storyboard"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "storyboard_projectId_nodeId_key" ON "storyboard"("projectId", "nodeId");

-- AddForeignKey
ALTER TABLE "storyboard" ADD CONSTRAINT "storyboard_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
