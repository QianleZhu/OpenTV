-- AlterTable
ALTER TABLE "project" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'workflow';

-- CreateTable
CREATE TABLE "canvas" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "graph" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "canvas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "canvas_projectId_key" ON "canvas"("projectId");

-- AddForeignKey
ALTER TABLE "canvas" ADD CONSTRAINT "canvas_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
