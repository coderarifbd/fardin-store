-- CreateTable
CREATE TABLE "sale_revisions" (
    "id" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "editedById" TEXT NOT NULL,
    "editedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_revisions" (
    "id" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "editedById" TEXT NOT NULL,
    "editedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sale_revisions_saleId_version_idx" ON "sale_revisions"("saleId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "sale_revisions_saleId_version_key" ON "sale_revisions"("saleId", "version");

-- CreateIndex
CREATE INDEX "purchase_revisions_purchaseId_version_idx" ON "purchase_revisions"("purchaseId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_revisions_purchaseId_version_key" ON "purchase_revisions"("purchaseId", "version");

-- AddForeignKey
ALTER TABLE "sale_revisions" ADD CONSTRAINT "sale_revisions_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_revisions" ADD CONSTRAINT "sale_revisions_editedById_fkey" FOREIGN KEY ("editedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_revisions" ADD CONSTRAINT "purchase_revisions_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_revisions" ADD CONSTRAINT "purchase_revisions_editedById_fkey" FOREIGN KEY ("editedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Ensure pg_trgm extension and GIN trigram indexes on brands & categories (in addition to products)
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS "products_name_trgm_idx" ON "products" USING GIN ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "products_nameBn_trgm_idx" ON "products" USING GIN ("nameBn" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "brands_name_trgm_idx" ON "brands" USING GIN ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "categories_name_trgm_idx" ON "categories" USING GIN ("name" gin_trgm_ops);
