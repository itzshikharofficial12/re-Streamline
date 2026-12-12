-- AlterEnum
ALTER TYPE "stream_status" ADD VALUE 'STARTING' BEFORE 'LIVE';

-- AlterTable
ALTER TABLE "streams" ADD COLUMN "disconnected_at" TIMESTAMP(3);
