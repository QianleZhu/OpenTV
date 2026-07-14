/*
  Warnings:

  - You are about to drop the column `inspirationId` on the `asset` table. All the data in the column will be lost.
  - You are about to drop the column `inspirationId` on the `workflow_run` table. All the data in the column will be lost.
  - You are about to drop the `inspiration` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropForeignKey
ALTER TABLE "asset" DROP CONSTRAINT "asset_inspirationId_fkey";

-- DropForeignKey
ALTER TABLE "inspiration" DROP CONSTRAINT "inspiration_createdById_fkey";

-- DropForeignKey
ALTER TABLE "inspiration" DROP CONSTRAINT "inspiration_projectId_fkey";

-- DropForeignKey
ALTER TABLE "workflow_run" DROP CONSTRAINT "workflow_run_inspirationId_fkey";

-- DropIndex
DROP INDEX "asset_inspirationId_idx";

-- DropIndex
DROP INDEX "workflow_run_inspirationId_idx";

-- AlterTable
ALTER TABLE "asset" DROP COLUMN "inspirationId",
ADD COLUMN     "contentObjectId" TEXT;

-- AlterTable
ALTER TABLE "workflow_run" DROP COLUMN "inspirationId",
ADD COLUMN     "contentObjectId" TEXT,
ADD COLUMN     "itemSelector" JSONB;

-- DropTable
DROP TABLE "inspiration";

-- CreateTable
CREATE TABLE "content_object" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "kind" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "schema" JSONB NOT NULL,
    "data" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "content_object_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "content_object_projectId_deletedAt_idx" ON "content_object"("projectId", "deletedAt");

-- CreateIndex
CREATE INDEX "content_object_createdById_idx" ON "content_object"("createdById");

-- CreateIndex
CREATE INDEX "asset_contentObjectId_idx" ON "asset"("contentObjectId");

-- CreateIndex
CREATE INDEX "workflow_run_contentObjectId_idx" ON "workflow_run"("contentObjectId");

-- AddForeignKey
ALTER TABLE "content_object" ADD CONSTRAINT "content_object_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_object" ADD CONSTRAINT "content_object_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_run" ADD CONSTRAINT "workflow_run_contentObjectId_fkey" FOREIGN KEY ("contentObjectId") REFERENCES "content_object"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset" ADD CONSTRAINT "asset_contentObjectId_fkey" FOREIGN KEY ("contentObjectId") REFERENCES "content_object"("id") ON DELETE SET NULL ON UPDATE CASCADE;
