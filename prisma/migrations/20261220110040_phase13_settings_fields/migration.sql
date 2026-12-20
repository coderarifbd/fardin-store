-- AlterTable
ALTER TABLE "settings" ADD COLUMN     "cashierMaxDiscountPct" DECIMAL(5,2) NOT NULL DEFAULT 5,
ADD COLUMN     "defaultLowStock" DECIMAL(14,3) NOT NULL DEFAULT 5,
ADD COLUMN     "defaultPrintSize" TEXT NOT NULL DEFAULT '80mm',
ADD COLUMN     "defaultSaleUnitMode" TEXT NOT NULL DEFAULT 'PRODUCT_DEFAULT',
ADD COLUMN     "showBanglaDigitsOnMemo" BOOLEAN NOT NULL DEFAULT true;
