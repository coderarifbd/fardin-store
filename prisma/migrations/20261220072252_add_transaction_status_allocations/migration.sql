-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "allocations" JSONB,
ADD COLUMN     "status" "DocStatus" NOT NULL DEFAULT 'POSTED';
