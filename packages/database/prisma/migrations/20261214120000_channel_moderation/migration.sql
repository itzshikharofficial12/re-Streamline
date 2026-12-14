-- CreateEnum
CREATE TYPE "unban_request_status" AS ENUM ('PENDING', 'APPROVED', 'DENIED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "notification_type" ADD VALUE 'CHAT_RESTRICTION';
ALTER TYPE "notification_type" ADD VALUE 'CHAT_WARNING';
ALTER TYPE "notification_type" ADD VALUE 'UNBAN_REQUEST';
ALTER TYPE "notification_type" ADD VALUE 'UNBAN_RESOLVED';

-- AlterTable
ALTER TABLE "channel_bans" ADD COLUMN     "category" TEXT;

-- AlterTable
ALTER TABLE "channel_chat_settings" ADD COLUMN     "allowed_terms" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "automod_level" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "blocked_terms" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "chat_delay_seconds" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "chat_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "followers_only_minutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "min_account_age_minutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "require_verified_email" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "rules" TEXT,
ADD COLUMN     "shield_mode" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "shield_snapshot" JSONB,
ADD COLUMN     "unique_chat" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "chat_messages" ADD COLUMN     "held" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "held_reason" TEXT,
ADD COLUMN     "reviewed_at" TIMESTAMP(3),
ADD COLUMN     "reviewed_by_id" TEXT;

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "body" TEXT;

-- CreateTable
CREATE TABLE "channel_vips" (
    "channel_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "channel_vips_pkey" PRIMARY KEY ("channel_id","user_id")
);

-- CreateTable
CREATE TABLE "channel_warnings" (
    "id" TEXT NOT NULL,
    "channel_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "reason" TEXT,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledged_at" TIMESTAMP(3),

    CONSTRAINT "channel_warnings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "channel_unban_requests" (
    "id" TEXT NOT NULL,
    "channel_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "status" "unban_request_status" NOT NULL DEFAULT 'PENDING',
    "resolved_by_id" TEXT,
    "resolution" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),

    CONSTRAINT "channel_unban_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "channel_user_notes" (
    "id" TEXT NOT NULL,
    "channel_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "channel_user_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "channel_mod_actions" (
    "id" TEXT NOT NULL,
    "channel_id" TEXT NOT NULL,
    "actor_id" TEXT,
    "action" TEXT NOT NULL,
    "target_user_id" TEXT,
    "details" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "channel_mod_actions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "channel_vips_user_id_idx" ON "channel_vips"("user_id");

-- CreateIndex
CREATE INDEX "channel_warnings_channel_id_user_id_idx" ON "channel_warnings"("channel_id", "user_id");

-- CreateIndex
CREATE INDEX "channel_unban_requests_channel_id_status_created_at_idx" ON "channel_unban_requests"("channel_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "channel_unban_requests_user_id_channel_id_idx" ON "channel_unban_requests"("user_id", "channel_id");

-- CreateIndex
CREATE INDEX "channel_user_notes_channel_id_user_id_idx" ON "channel_user_notes"("channel_id", "user_id");

-- CreateIndex
CREATE INDEX "channel_mod_actions_channel_id_created_at_idx" ON "channel_mod_actions"("channel_id", "created_at");

-- CreateIndex
CREATE INDEX "channel_mod_actions_channel_id_target_user_id_idx" ON "channel_mod_actions"("channel_id", "target_user_id");

-- CreateIndex
CREATE INDEX "chat_messages_held_created_at_idx" ON "chat_messages"("held", "created_at");

-- AddForeignKey
ALTER TABLE "channel_vips" ADD CONSTRAINT "channel_vips_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_vips" ADD CONSTRAINT "channel_vips_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_warnings" ADD CONSTRAINT "channel_warnings_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_warnings" ADD CONSTRAINT "channel_warnings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_unban_requests" ADD CONSTRAINT "channel_unban_requests_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_unban_requests" ADD CONSTRAINT "channel_unban_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_user_notes" ADD CONSTRAINT "channel_user_notes_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_user_notes" ADD CONSTRAINT "channel_user_notes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_mod_actions" ADD CONSTRAINT "channel_mod_actions_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

