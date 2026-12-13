-- 每集最多一份剪辑稿；删除集时一起清理。
CREATE TABLE "episode_edit" (
    "episodeId" TEXT NOT NULL,
    "doc" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "episode_edit_pkey" PRIMARY KEY ("episodeId"),
    CONSTRAINT "episode_edit_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "episode"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
