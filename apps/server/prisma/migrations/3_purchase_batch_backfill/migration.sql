-- Existing purchase batches predate per-batch remaining tracking.
-- Treat their full received quantity as remaining until future sales consume them,
-- instead of leaving NULL which would mark cost provenance as unknown.
UPDATE "PurchaseItem"
SET "remainingQuantity" = "quantity"
WHERE "remainingQuantity" IS NULL;
