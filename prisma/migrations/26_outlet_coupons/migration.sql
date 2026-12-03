-- Outlet coupons: single reusable codes, unique serial ranges (LMW-<TAG>-001..150),
-- and unique random codes (LMW-<TAG>-<4..8 chars>), plus coupon tracking on bills.

CREATE TYPE "CouponType" AS ENUM ('SINGLE', 'UNIQUE_SERIAL', 'UNIQUE_RANDOM');

CREATE TABLE "outlet_coupons" (
    "id" TEXT NOT NULL,
    "outlet_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "CouponType" NOT NULL,
    "code" TEXT,
    "tag" TEXT,
    "serial_start" INTEGER,
    "serial_end" INTEGER,
    "serial_width" INTEGER,
    "random_length" INTEGER,
    "quantity" INTEGER,
    "discount_type" "DiscountType" NOT NULL,
    "discount_value" DECIMAL(10,2) NOT NULL,
    "min_bill_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "valid_till" DATE NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_type" "OfferChangeActor" NOT NULL DEFAULT 'SUPER_ADMIN',
    "created_by_email" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "outlet_coupons_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "coupon_codes" (
    "id" TEXT NOT NULL,
    "coupon_id" TEXT NOT NULL,
    "outlet_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "redeemed_at" TIMESTAMP(3),
    "bill_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coupon_codes_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "bills" ADD COLUMN "coupon_id" TEXT;
ALTER TABLE "bills" ADD COLUMN "coupon_code" TEXT;

CREATE UNIQUE INDEX "outlet_coupons_outlet_id_code_key" ON "outlet_coupons"("outlet_id", "code");
CREATE INDEX "outlet_coupons_outlet_id_is_active_idx" ON "outlet_coupons"("outlet_id", "is_active");

CREATE UNIQUE INDEX "coupon_codes_bill_id_key" ON "coupon_codes"("bill_id");
CREATE UNIQUE INDEX "coupon_codes_outlet_id_code_key" ON "coupon_codes"("outlet_id", "code");
CREATE INDEX "coupon_codes_coupon_id_redeemed_at_idx" ON "coupon_codes"("coupon_id", "redeemed_at");

CREATE INDEX "bills_coupon_id_idx" ON "bills"("coupon_id");

ALTER TABLE "outlet_coupons" ADD CONSTRAINT "outlet_coupons_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "coupon_codes" ADD CONSTRAINT "coupon_codes_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "outlet_coupons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "coupon_codes" ADD CONSTRAINT "coupon_codes_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "coupon_codes" ADD CONSTRAINT "coupon_codes_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "bills"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "bills" ADD CONSTRAINT "bills_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "outlet_coupons"("id") ON DELETE SET NULL ON UPDATE CASCADE;
