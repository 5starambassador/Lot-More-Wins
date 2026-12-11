-- Invite links: the merchant whose invite a merchant partner registered with. Additive only.

-- AlterTable
ALTER TABLE "merchant_partners" ADD COLUMN     "referred_by_merchant_id" TEXT;

-- CreateIndex
CREATE INDEX "merchant_partners_referred_by_merchant_id_idx" ON "merchant_partners"("referred_by_merchant_id");

-- AddForeignKey
ALTER TABLE "merchant_partners" ADD CONSTRAINT "merchant_partners_referred_by_merchant_id_fkey" FOREIGN KEY ("referred_by_merchant_id") REFERENCES "merchant_partners"("id") ON DELETE SET NULL ON UPDATE CASCADE;
