-- User management suspension + negotiated per-business subscription pricing + WhatsApp delivery log.
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "suspended" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "suspendedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "suspendedReason" TEXT;

ALTER TABLE "Subscription"
  ADD COLUMN IF NOT EXISTS "customMonthlyPrice" DECIMAL(18,4),
  ADD COLUMN IF NOT EXISTS "customPriceNote" TEXT;

CREATE TABLE IF NOT EXISTS "WhatsAppLog" (
  "id" TEXT NOT NULL,
  "businessId" TEXT,
  "toPhone" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "providerId" TEXT,
  "error" TEXT,
  "relatedType" TEXT,
  "relatedId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WhatsAppLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "WhatsAppLog_businessId_createdAt_idx" ON "WhatsAppLog" ("businessId", "createdAt");
CREATE INDEX IF NOT EXISTS "WhatsAppLog_status_createdAt_idx" ON "WhatsAppLog" ("status", "createdAt");
