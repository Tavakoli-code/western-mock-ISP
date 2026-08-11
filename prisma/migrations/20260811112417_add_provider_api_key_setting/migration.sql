-- AlterTable
ALTER TABLE "isp_bills" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "isp_customers" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "isp_payments" ALTER COLUMN "updated_at" DROP DEFAULT;

-- CreateTable
CREATE TABLE "provider_api_key_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "header_name" TEXT NOT NULL DEFAULT 'X-API-Key',
    "api_key_hash" TEXT NOT NULL,
    "api_key_last4" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "provider_api_key_settings_pkey" PRIMARY KEY ("id")
);
