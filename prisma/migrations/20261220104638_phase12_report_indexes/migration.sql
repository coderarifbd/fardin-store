-- CreateIndex
CREATE INDEX "purchase_returns_date_idx" ON "purchase_returns"("date");

-- CreateIndex
CREATE INDEX "salary_payments_month_idx" ON "salary_payments"("month");

-- CreateIndex
CREATE INDEX "sale_returns_date_idx" ON "sale_returns"("date");

-- CreateIndex
CREATE INDEX "stock_movements_type_date_idx" ON "stock_movements"("type", "date");

-- CreateIndex
CREATE INDEX "transactions_date_idx" ON "transactions"("date");
