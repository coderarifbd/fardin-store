-- CreateTable
CREATE TABLE "login_attempts" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "failedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "login_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "login_attempts_phone_failedAt_idx" ON "login_attempts"("phone", "failedAt");
