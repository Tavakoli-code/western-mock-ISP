-- CreateEnum
CREATE TYPE "IspCustomerStatus" AS ENUM ('active', 'suspended', 'inactive');

-- CreateEnum
CREATE TYPE "IspBillStatus" AS ENUM ('unpaid', 'overdue', 'paid', 'cancelled');

-- CreateEnum
CREATE TYPE "IspPaymentStatus" AS ENUM ('accepted', 'reversed');

-- CreateTable
CREATE TABLE "isp_customers" (
    "id" UUID NOT NULL,
    "customer_number" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "address" TEXT,
    "package_name" TEXT NOT NULL,
    "bandwidth_mbps" INTEGER NOT NULL,
    "status" "IspCustomerStatus" NOT NULL DEFAULT 'active',
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "isp_customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "isp_bills" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "bill_number" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'AFN',
    "status" "IspBillStatus" NOT NULL DEFAULT 'unpaid',
    "issued_at" TIMESTAMPTZ(6) NOT NULL,
    "due_date" TIMESTAMPTZ(6) NOT NULL,
    "paid_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "isp_bills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "isp_payments" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "bill_id" UUID NOT NULL,
    "payment_intent_id" TEXT NOT NULL,
    "transaction_id" TEXT,
    "provider_payment_ref" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" "IspPaymentStatus" NOT NULL DEFAULT 'accepted',
    "gateway" TEXT,
    "gateway_reference" TEXT,
    "paid_at" TIMESTAMPTZ(6) NOT NULL,
    "request_payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "isp_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "isp_customers_customer_number_key" ON "isp_customers"("customer_number");
CREATE INDEX "isp_customers_status_idx" ON "isp_customers"("status");
CREATE INDEX "isp_customers_deleted_at_idx" ON "isp_customers"("deleted_at");
CREATE UNIQUE INDEX "isp_bills_bill_number_key" ON "isp_bills"("bill_number");
CREATE INDEX "isp_bills_customer_id_status_idx" ON "isp_bills"("customer_id", "status");
CREATE INDEX "isp_bills_due_date_idx" ON "isp_bills"("due_date");
CREATE UNIQUE INDEX "isp_payments_payment_intent_id_key" ON "isp_payments"("payment_intent_id");
CREATE UNIQUE INDEX "isp_payments_transaction_id_key" ON "isp_payments"("transaction_id");
CREATE UNIQUE INDEX "isp_payments_provider_payment_ref_key" ON "isp_payments"("provider_payment_ref");
CREATE INDEX "isp_payments_customer_id_created_at_idx" ON "isp_payments"("customer_id", "created_at");
CREATE INDEX "isp_payments_bill_id_created_at_idx" ON "isp_payments"("bill_id", "created_at");

-- AddForeignKey
ALTER TABLE "isp_bills" ADD CONSTRAINT "isp_bills_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "isp_customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "isp_payments" ADD CONSTRAINT "isp_payments_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "isp_customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "isp_payments" ADD CONSTRAINT "isp_payments_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "isp_bills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
