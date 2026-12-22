-- AlterTable
ALTER TABLE "streams" ADD COLUMN     "publish_session" TEXT,
ADD COLUMN     "video_missing" BOOLEAN NOT NULL DEFAULT false;

