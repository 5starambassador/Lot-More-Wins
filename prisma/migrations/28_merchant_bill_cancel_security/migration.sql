-- Merchant Partner programme: cancelled bills (with the commission taken back), GST / service charge
-- on merchant bills, sessions that end on a password change, the 24-hour payout hold after a UPI
-- change, deleted accounts, and notes on manual payouts. Additive only.

-- AlterEnum
ALTER TYPE "MerchantWalletEntryType" ADD VALUE 'COMMISSION_REVERSAL';

-- AlterTable
ALTER TABLE "merchant_partners" ADD COLUMN     "deleted_at" TIMESTAMP(3),
ADD COLUMN     "session_version" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "upi_changed_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "merchant_bills" ADD COLUMN     "below_minimum_bill" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "cancel_reason" TEXT,
ADD COLUMN     "cancelled_at" TIMESTAMP(3),
ADD COLUMN     "cancelled_by_id" TEXT,
ADD COLUMN     "gst_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "gst_percentage" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "service_charge_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "taxable_amount" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "merchant_payouts" ADD COLUMN     "created_by_id" TEXT,
ADD COLUMN     "note" TEXT;

-- Bills so far had no service charge or GST: the amount after discount is what the guest paid.
UPDATE "merchant_bills" SET "taxable_amount" = "final_amount";

-- Accounts deleted in the app before deleted_at existed.
UPDATE "merchant_partners" SET "deleted_at" = "updated_at" WHERE "mobile" LIKE 'deleted-%';

-- DropIndex
DROP INDEX "merchant_wallet_entries_bill_id_key";

-- CreateIndex
CREATE UNIQUE INDEX "merchant_wallet_entries_bill_id_type_key" ON "merchant_wallet_entries"("bill_id", "type");
