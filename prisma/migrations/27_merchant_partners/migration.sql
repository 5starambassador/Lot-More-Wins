-- Merchant Partner programme (HOPE Hub moved into LMW): merchant partners, their guests, referral
-- bills, ₹ wallet ledger, weekly UPI payouts and payout sheet uploads; programme defaults on
-- program_settings and per-outlet overrides on outlets. Additive only.

-- CreateEnum
CREATE TYPE "MerchantWalletEntryType" AS ENUM ('COMMISSION', 'PAYOUT', 'ADJUSTMENT', 'LEGACY_WELCOME_BONUS', 'LEGACY_TIER_REWARD');

-- AlterTable
ALTER TABLE "outlets" ADD COLUMN     "merchant_commission_percentage" DECIMAL(5,2),
ADD COLUMN     "merchant_discount_percentage" DECIMAL(5,2),
ADD COLUMN     "merchant_program_enabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "program_settings" ADD COLUMN     "merchant_android_app_link_type" "AppLinkType" NOT NULL DEFAULT 'STORE',
ADD COLUMN     "merchant_android_app_url" TEXT,
ADD COLUMN     "merchant_commission_percentage" DECIMAL(5,2) NOT NULL DEFAULT 7.5,
ADD COLUMN     "merchant_discount_percentage" DECIMAL(5,2) NOT NULL DEFAULT 7.5,
ADD COLUMN     "merchant_ios_app_link_type" "AppLinkType" NOT NULL DEFAULT 'STORE',
ADD COLUMN     "merchant_ios_app_url" TEXT,
ADD COLUMN     "merchant_payout_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "merchant_payout_minimum" DECIMAL(12,2) NOT NULL DEFAULT 100,
ADD COLUMN     "merchant_payout_weekday" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "merchant_wallet_display" "WalletDisplay" NOT NULL DEFAULT 'RUPEES';

-- CreateTable
CREATE TABLE "merchant_partners" (
    "id" TEXT NOT NULL,
    "merchant_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contact_name" TEXT,
    "mobile" TEXT NOT NULL,
    "email" TEXT,
    "password_hash" TEXT,
    "legacy_password_hash" TEXT,
    "business_type" TEXT,
    "address" TEXT,
    "city" TEXT,
    "pincode" TEXT,
    "upi_id" TEXT,
    "status" "PartnerStatus" NOT NULL DEFAULT 'PENDING',
    "commission_override" DECIMAL(5,2),
    "discount_override" DECIMAL(5,2),
    "referred_by_text" TEXT,
    "hope_partner_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "merchant_partners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "merchant_guests" (
    "id" TEXT NOT NULL,
    "mobile" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "merchant_partner_id" TEXT NOT NULL,
    "hope_guest_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "merchant_guests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "merchant_bills" (
    "id" TEXT NOT NULL,
    "bill_number" TEXT NOT NULL,
    "outlet_id" TEXT,
    "merchant_partner_id" TEXT NOT NULL,
    "guest_id" TEXT NOT NULL,
    "bill_amount" DECIMAL(12,2) NOT NULL,
    "discount_percentage" DECIMAL(5,2) NOT NULL,
    "discount_amount" DECIMAL(12,2) NOT NULL,
    "final_amount" DECIMAL(12,2) NOT NULL,
    "commission_percentage" DECIMAL(5,2) NOT NULL,
    "commission_amount" DECIMAL(12,2) NOT NULL,
    "rate_source" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "created_by_admin_id" TEXT,
    "hope_scan_log_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "merchant_bills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "merchant_wallet_entries" (
    "id" TEXT NOT NULL,
    "merchant_partner_id" TEXT NOT NULL,
    "type" "MerchantWalletEntryType" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "bill_id" TEXT,
    "payout_id" TEXT,
    "note" TEXT,
    "created_by_id" TEXT,
    "hope_source_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "merchant_wallet_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "merchant_payouts" (
    "id" TEXT NOT NULL,
    "payout_number" TEXT NOT NULL,
    "merchant_partner_id" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "status" "PayoutStatus" NOT NULL DEFAULT 'PENDING',
    "source" "PayoutSource" NOT NULL,
    "upi_id" TEXT NOT NULL,
    "week_key" TEXT,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paid_amount" DECIMAL(12,2),
    "paid_on" DATE,
    "upi_txn_ref" TEXT,
    "failure_note" TEXT,
    "settled_at" TIMESTAMP(3),
    "upload_id" TEXT,
    "hope_payout_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "merchant_payouts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "merchant_payout_uploads" (
    "id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_hash" TEXT NOT NULL,
    "uploaded_by_id" TEXT NOT NULL,
    "uploaded_by_email" TEXT NOT NULL,
    "row_count" INTEGER NOT NULL,
    "paid_count" INTEGER NOT NULL,
    "failed_count" INTEGER NOT NULL,
    "unchanged_count" INTEGER NOT NULL,
    "paid_amount" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "merchant_payout_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "merchant_partners_merchant_code_key" ON "merchant_partners"("merchant_code");

-- CreateIndex
CREATE UNIQUE INDEX "merchant_partners_mobile_key" ON "merchant_partners"("mobile");

-- CreateIndex
CREATE UNIQUE INDEX "merchant_partners_email_key" ON "merchant_partners"("email");

-- CreateIndex
CREATE UNIQUE INDEX "merchant_partners_hope_partner_id_key" ON "merchant_partners"("hope_partner_id");

-- CreateIndex
CREATE INDEX "merchant_partners_status_idx" ON "merchant_partners"("status");

-- CreateIndex
CREATE UNIQUE INDEX "merchant_guests_mobile_key" ON "merchant_guests"("mobile");

-- CreateIndex
CREATE UNIQUE INDEX "merchant_guests_hope_guest_id_key" ON "merchant_guests"("hope_guest_id");

-- CreateIndex
CREATE INDEX "merchant_guests_merchant_partner_id_idx" ON "merchant_guests"("merchant_partner_id");

-- CreateIndex
CREATE UNIQUE INDEX "merchant_bills_bill_number_key" ON "merchant_bills"("bill_number");

-- CreateIndex
CREATE UNIQUE INDEX "merchant_bills_hope_scan_log_id_key" ON "merchant_bills"("hope_scan_log_id");

-- CreateIndex
CREATE INDEX "merchant_bills_merchant_partner_id_created_at_idx" ON "merchant_bills"("merchant_partner_id", "created_at");

-- CreateIndex
CREATE INDEX "merchant_bills_outlet_id_created_at_idx" ON "merchant_bills"("outlet_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "merchant_bills_outlet_id_idempotency_key_key" ON "merchant_bills"("outlet_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "merchant_wallet_entries_bill_id_key" ON "merchant_wallet_entries"("bill_id");

-- CreateIndex
CREATE UNIQUE INDEX "merchant_wallet_entries_hope_source_id_key" ON "merchant_wallet_entries"("hope_source_id");

-- CreateIndex
CREATE INDEX "merchant_wallet_entries_merchant_partner_id_created_at_idx" ON "merchant_wallet_entries"("merchant_partner_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "merchant_payouts_payout_number_key" ON "merchant_payouts"("payout_number");

-- CreateIndex
CREATE UNIQUE INDEX "merchant_payouts_upi_txn_ref_key" ON "merchant_payouts"("upi_txn_ref");

-- CreateIndex
CREATE UNIQUE INDEX "merchant_payouts_hope_payout_id_key" ON "merchant_payouts"("hope_payout_id");

-- CreateIndex
CREATE INDEX "merchant_payouts_status_requested_at_idx" ON "merchant_payouts"("status", "requested_at");

-- CreateIndex
CREATE UNIQUE INDEX "merchant_payouts_merchant_partner_id_week_key_key" ON "merchant_payouts"("merchant_partner_id", "week_key");

-- CreateIndex
CREATE INDEX "merchant_payout_uploads_created_at_idx" ON "merchant_payout_uploads"("created_at");

-- AddForeignKey
ALTER TABLE "merchant_guests" ADD CONSTRAINT "merchant_guests_merchant_partner_id_fkey" FOREIGN KEY ("merchant_partner_id") REFERENCES "merchant_partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "merchant_bills" ADD CONSTRAINT "merchant_bills_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "merchant_bills" ADD CONSTRAINT "merchant_bills_merchant_partner_id_fkey" FOREIGN KEY ("merchant_partner_id") REFERENCES "merchant_partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "merchant_bills" ADD CONSTRAINT "merchant_bills_guest_id_fkey" FOREIGN KEY ("guest_id") REFERENCES "merchant_guests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "merchant_wallet_entries" ADD CONSTRAINT "merchant_wallet_entries_merchant_partner_id_fkey" FOREIGN KEY ("merchant_partner_id") REFERENCES "merchant_partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "merchant_wallet_entries" ADD CONSTRAINT "merchant_wallet_entries_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "merchant_bills"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "merchant_wallet_entries" ADD CONSTRAINT "merchant_wallet_entries_payout_id_fkey" FOREIGN KEY ("payout_id") REFERENCES "merchant_payouts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "merchant_payouts" ADD CONSTRAINT "merchant_payouts_merchant_partner_id_fkey" FOREIGN KEY ("merchant_partner_id") REFERENCES "merchant_partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "merchant_payouts" ADD CONSTRAINT "merchant_payouts_upload_id_fkey" FOREIGN KEY ("upload_id") REFERENCES "merchant_payout_uploads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

