-- CreateTable
CREATE TABLE "agent_config" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "model" TEXT,
    "thinking" BOOLEAN NOT NULL DEFAULT true,
    "temperature" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "maxTurns" INTEGER NOT NULL DEFAULT 16,
    "instructions" TEXT NOT NULL DEFAULT '',
    "tools" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_config_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "agent_config_projectId_key" ON "agent_config"("projectId");

-- AddForeignKey
ALTER TABLE "agent_config" ADD CONSTRAINT "agent_config_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
