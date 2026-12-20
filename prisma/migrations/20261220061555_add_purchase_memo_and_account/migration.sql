-- AlterTable
ALTER TABLE "purchases" ADD COLUMN     "accountId" TEXT,
ADD COLUMN     "supplierMemoNo" TEXT;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
