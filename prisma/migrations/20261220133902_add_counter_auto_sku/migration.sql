-- CreateTable
CREATE TABLE "counters" (
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "counters_pkey" PRIMARY KEY ("key")
);

-- Initialize product_sku counter from highest existing P-<digits> SKU so
-- production deployments via `prisma migrate deploy` seamlessly continue numbering.
INSERT INTO "counters" ("key", "value")
SELECT
    'product_sku',
    COALESCE(
        MAX(CAST(SUBSTRING("sku" FROM '^P-([0-9]+)$') AS INTEGER)),
        0
    )
FROM "products"
WHERE "sku" ~ '^P-[0-9]+$'
ON CONFLICT ("key") DO UPDATE
SET "value" = GREATEST("counters"."value", EXCLUDED."value");
