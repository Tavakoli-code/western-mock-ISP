CREATE TABLE "isp_hpp_checkouts" (
    "id" UUID NOT NULL,
    "bill_id" UUID NOT NULL,
    "payment_id" TEXT,
    "redirect_url" TEXT,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    CONSTRAINT "isp_hpp_checkouts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "isp_hpp_checkouts_bill_id_key" ON "isp_hpp_checkouts"("bill_id");
CREATE UNIQUE INDEX "isp_hpp_checkouts_payment_id_key" ON "isp_hpp_checkouts"("payment_id");

ALTER TABLE "isp_hpp_checkouts" ADD CONSTRAINT "isp_hpp_checkouts_bill_id_fkey"
    FOREIGN KEY ("bill_id") REFERENCES "isp_bills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
