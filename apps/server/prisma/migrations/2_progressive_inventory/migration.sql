-- Progressive inventory, unknown stock/cost statuses and detailed cost provenance.
ALTER TABLE "Product"
  ADD COLUMN IF NOT EXISTS "stockStatus" TEXT NOT NULL DEFAULT 'known',
  ADD COLUMN IF NOT EXISTS "costStatus" TEXT NOT NULL DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS "stockCountedAt" TIMESTAMP(3);

-- Preserve legacy products with a recorded purchase price as confirmed cost.
UPDATE "Product"
SET "costStatus" = 'confirmed',
    "weightedAvgCost" = CASE WHEN "weightedAvgCost" = 0 THEN "purchasePrice" ELSE "weightedAvgCost" END
WHERE "purchasePrice" > 0;

ALTER TABLE "PurchaseItem"
  ADD COLUMN IF NOT EXISTS "remainingQuantity" DECIMAL(18,4),
  ADD COLUMN IF NOT EXISTS "costStatus" TEXT NOT NULL DEFAULT 'confirmed';

ALTER TABLE "SaleItem"
  ADD COLUMN IF NOT EXISTS "costStatus" TEXT NOT NULL DEFAULT 'confirmed';

ALTER TABLE "SaleReturnItem"
  ADD COLUMN IF NOT EXISTS "costStatus" TEXT NOT NULL DEFAULT 'confirmed';

ALTER TABLE "Sale"
  ADD COLUMN IF NOT EXISTS "costStatus" TEXT NOT NULL DEFAULT 'confirmed',
  ADD COLUMN IF NOT EXISTS "confirmedRevenue" DECIMAL(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "estimatedRevenue" DECIMAL(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "unknownCostRevenue" DECIMAL(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "confirmedCogs" DECIMAL(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "estimatedCogs" DECIMAL(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "confirmedGrossProfit" DECIMAL(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "estimatedGrossProfit" DECIMAL(18,4) NOT NULL DEFAULT 0;

-- Existing sales had their cost recorded in cogs/grossProfit; classify them as confirmed.
UPDATE "Sale"
SET "confirmedRevenue" = "total",
    "confirmedCogs" = "cogs",
    "confirmedGrossProfit" = "grossProfit"
WHERE "confirmedRevenue" = 0 AND "confirmedCogs" = 0 AND "confirmedGrossProfit" = 0;

CREATE TABLE IF NOT EXISTS "ProductCostHistory" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "cost" DECIMAL(18,4) NOT NULL,
  "sourcePurchaseId" TEXT,
  "sourcePurchaseItemId" TEXT,
  "verificationStatus" TEXT NOT NULL DEFAULT 'confirmed',
  "effectiveDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "note" TEXT,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductCostHistory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ProductCostHistory_businessId_productId_effectiveDate_idx"
  ON "ProductCostHistory" ("businessId", "productId", "effectiveDate");
CREATE INDEX IF NOT EXISTS "ProductCostHistory_sourcePurchaseItemId_idx"
  ON "ProductCostHistory" ("sourcePurchaseItemId");
