-- AlterTable
ALTER TABLE "recordings" ADD COLUMN     "view_count" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "watch_history" ADD COLUMN     "progress_seconds" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "recording_likes" (
    "user_id" TEXT NOT NULL,
    "recording_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recording_likes_pkey" PRIMARY KEY ("user_id","recording_id")
);

-- CreateIndex
CREATE INDEX "recording_likes_recording_id_idx" ON "recording_likes"("recording_id");

-- AddForeignKey
ALTER TABLE "recording_likes" ADD CONSTRAINT "recording_likes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recording_likes" ADD CONSTRAINT "recording_likes_recording_id_fkey" FOREIGN KEY ("recording_id") REFERENCES "recordings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

