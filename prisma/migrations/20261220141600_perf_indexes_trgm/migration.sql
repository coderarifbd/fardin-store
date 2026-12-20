-- CreateIndex
CREATE INDEX "attendances_date_idx" ON "attendances"("date");

-- CreateIndex
CREATE INDEX "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_userId_createdAt_idx" ON "audit_logs"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_entity_createdAt_idx" ON "audit_logs"("entity", "createdAt");

-- CreateIndex
CREATE INDEX "customers_name_idx" ON "customers"("name");

-- CreateIndex
CREATE INDEX "customers_isActive_isWalkIn_balance_idx" ON "customers"("isActive", "isWalkIn", "balance");

-- CreateIndex
CREATE INDEX "employee_advances_employeeId_isSettled_idx" ON "employee_advances"("employeeId", "isSettled");

-- CreateIndex
CREATE INDEX "expenses_status_date_idx" ON "expenses"("status", "date");

-- CreateIndex
CREATE INDEX "expenses_categoryId_status_date_idx" ON "expenses"("categoryId", "status", "date");

-- CreateIndex
CREATE INDEX "expenses_createdById_date_idx" ON "expenses"("createdById", "date");

-- CreateIndex
CREATE INDEX "products_nameBn_idx" ON "products"("nameBn");

-- CreateIndex
CREATE INDEX "products_isActive_name_idx" ON "products"("isActive", "name");

-- CreateIndex
CREATE INDEX "products_categoryId_idx" ON "products"("categoryId");

-- CreateIndex
CREATE INDEX "products_brandId_idx" ON "products"("brandId");

-- CreateIndex
CREATE INDEX "purchase_items_purchaseId_idx" ON "purchase_items"("purchaseId");

-- CreateIndex
CREATE INDEX "purchase_items_productId_idx" ON "purchase_items"("productId");

-- CreateIndex
CREATE INDEX "purchases_status_date_idx" ON "purchases"("status", "date");

-- CreateIndex
CREATE INDEX "purchases_supplierId_status_date_idx" ON "purchases"("supplierId", "status", "date");

-- CreateIndex
CREATE INDEX "sale_items_saleId_idx" ON "sale_items"("saleId");

-- CreateIndex
CREATE INDEX "sale_items_productId_idx" ON "sale_items"("productId");

-- CreateIndex
CREATE INDEX "sales_status_date_idx" ON "sales"("status", "date");

-- CreateIndex
CREATE INDEX "sales_customerId_status_date_idx" ON "sales"("customerId", "status", "date");

-- CreateIndex
CREATE INDEX "sales_createdById_status_date_idx" ON "sales"("createdById", "status", "date");

-- CreateIndex
CREATE INDEX "suppliers_name_idx" ON "suppliers"("name");

-- CreateIndex
CREATE INDEX "suppliers_phone_idx" ON "suppliers"("phone");

-- CreateIndex
CREATE INDEX "suppliers_isActive_balance_idx" ON "suppliers"("isActive", "balance");

-- CreateIndex
CREATE INDEX "transactions_accountId_status_date_idx" ON "transactions"("accountId", "status", "date");

-- CreateIndex
CREATE INDEX "transactions_status_date_idx" ON "transactions"("status", "date");

-- CreateIndex
CREATE INDEX "transactions_partyType_partyId_status_idx" ON "transactions"("partyType", "partyId", "status");

-- CreateIndex
CREATE INDEX "transactions_refType_refId_idx" ON "transactions"("refType", "refId");

-- Enable pg_trgm for fast Bangla/English ILIKE '%...%' contains searches
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Trigram GIN indexes for POS / product / party search
CREATE INDEX IF NOT EXISTS "products_name_trgm_idx" ON "products" USING GIN ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "products_nameBn_trgm_idx" ON "products" USING GIN ("nameBn" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "products_sku_trgm_idx" ON "products" USING GIN ("sku" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "products_barcode_trgm_idx" ON "products" USING GIN ("barcode" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "customers_name_trgm_idx" ON "customers" USING GIN ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "customers_phone_trgm_idx" ON "customers" USING GIN ("phone" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "suppliers_name_trgm_idx" ON "suppliers" USING GIN ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "suppliers_phone_trgm_idx" ON "suppliers" USING GIN ("phone" gin_trgm_ops);
