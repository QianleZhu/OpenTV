-- CreateTable
CREATE TABLE "prompt_skill" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "category" TEXT NOT NULL DEFAULT 'general',
    "body" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'user',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "prompt_skill_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "prompt_skill_projectId_deletedAt_idx" ON "prompt_skill"("projectId", "deletedAt");

-- AddForeignKey
ALTER TABLE "prompt_skill" ADD CONSTRAINT "prompt_skill_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
