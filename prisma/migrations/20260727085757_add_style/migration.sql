-- CreateTable
CREATE TABLE "style" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "scriptSkillIds" TEXT[],
    "shotsSkillIds" TEXT[],
    "imageSkillIds" TEXT[],
    "source" TEXT NOT NULL DEFAULT 'user',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "style_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "style_organizationId_deletedAt_idx" ON "style"("organizationId", "deletedAt");

-- AddForeignKey
ALTER TABLE "style" ADD CONSTRAINT "style_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
