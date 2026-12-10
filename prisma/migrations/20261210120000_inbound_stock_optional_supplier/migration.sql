-- Allow branch stock receipts without a supplier (walk-in / unknown deliveries)
ALTER TABLE "inbound_stock" ALTER COLUMN "supplierId" DROP NOT NULL;

ALTER TABLE "inbound_stock" DROP CONSTRAINT IF EXISTS "inbound_stock_supplierId_fkey";
ALTER TABLE "inbound_stock"
  ADD CONSTRAINT "inbound_stock_supplierId_fkey"
  FOREIGN KEY ("supplierId") REFERENCES "supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;
