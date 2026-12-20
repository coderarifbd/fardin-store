-- DropIndex
DROP INDEX "salary_payments_employeeId_month_key";

-- AlterTable
ALTER TABLE "employee_advances" ADD COLUMN     "note" TEXT,
ADD COLUMN     "settledAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "salary_payments" ADD COLUMN     "absentDays" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "halfDays" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "leaveDays" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "presentDays" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "status" "DocStatus" NOT NULL DEFAULT 'POSTED';

-- CreateTable
CREATE TABLE "salary_advance_adjustments" (
    "id" TEXT NOT NULL,
    "salaryPaymentId" TEXT NOT NULL,
    "employeeAdvanceId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "salary_advance_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "salary_advance_adjustments_salaryPaymentId_idx" ON "salary_advance_adjustments"("salaryPaymentId");

-- CreateIndex
CREATE INDEX "salary_advance_adjustments_employeeAdvanceId_idx" ON "salary_advance_adjustments"("employeeAdvanceId");

-- CreateIndex
CREATE INDEX "salary_payments_employeeId_month_idx" ON "salary_payments"("employeeId", "month");

-- AddForeignKey
ALTER TABLE "salary_payments" ADD CONSTRAINT "salary_payments_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_advance_adjustments" ADD CONSTRAINT "salary_advance_adjustments_salaryPaymentId_fkey" FOREIGN KEY ("salaryPaymentId") REFERENCES "salary_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_advance_adjustments" ADD CONSTRAINT "salary_advance_adjustments_employeeAdvanceId_fkey" FOREIGN KEY ("employeeAdvanceId") REFERENCES "employee_advances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Partial unique index: at most one POSTED salary payment per employee per month
CREATE UNIQUE INDEX "salary_payments_employee_month_posted_key" ON "salary_payments"("employeeId", "month") WHERE "status" = 'POSTED';
