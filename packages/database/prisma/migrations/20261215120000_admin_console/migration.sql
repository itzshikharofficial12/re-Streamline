-- CreateEnum
CREATE TYPE "report_priority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "account_appeal_status" AS ENUM ('PENDING', 'APPROVED', 'DENIED');

-- AlterEnum
ALTER TYPE "notification_type" ADD VALUE 'PLATFORM_ACTION';

-- AlterTable
ALTER TABLE "reports" ADD COLUMN     "assigned_to_id" TEXT,
ADD COLUMN     "priority" "report_priority" NOT NULL DEFAULT 'NORMAL',
ADD COLUMN     "resolution" TEXT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "suspended_by_id" TEXT,
ADD COLUMN     "suspended_until" TIMESTAMP(3),
ADD COLUMN     "suspension_category" TEXT,
ADD COLUMN     "suspension_reason" TEXT,
ADD COLUMN     "terms_accepted_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "account_appeals" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "status" "account_appeal_status" NOT NULL DEFAULT 'PENDING',
    "resolved_by_id" TEXT,
    "resolution" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),

    CONSTRAINT "account_appeals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_settings" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "signups_enabled" BOOLEAN NOT NULL DEFAULT true,
    "maintenance_mode" BOOLEAN NOT NULL DEFAULT false,
    "maintenance_message" TEXT,
    "announcement" TEXT,
    "announcement_tone" TEXT NOT NULL DEFAULT 'info',
    "announcement_link" TEXT,
    "announcement_until" TIMESTAMP(3),
    "operator_name" TEXT,
    "contact_email" TEXT,
    "legal_email" TEXT,
    "grievance_officer" TEXT,
    "grievance_email" TEXT,
    "minimum_age" INTEGER NOT NULL DEFAULT 13,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" TEXT,

    CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "account_appeals_status_created_at_idx" ON "account_appeals"("status", "created_at");

-- CreateIndex
CREATE INDEX "account_appeals_user_id_idx" ON "account_appeals"("user_id");

-- CreateIndex
CREATE INDEX "reports_target_user_id_status_idx" ON "reports"("target_user_id", "status");

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_assigned_to_id_fkey" FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_appeals" ADD CONSTRAINT "account_appeals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

