-- AlterTable
ALTER TABLE "streams" ADD COLUMN     "is_mature" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "language" TEXT,
ADD COLUMN     "paid_promotion" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "record_replay" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "scheduled_for" TIMESTAMP(3),
ADD COLUMN     "thumbnail_key" TEXT;

