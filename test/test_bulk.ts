/**
 * test_bulk.ts — createMany, updateMany, deleteMany, count integration tests.
 * Uses NativeCurrencyPrice model, chainId range 920001–920020.
 */
import { createPrismaClient } from "perry-prisma";
import { eq, ok, isNull, isNotNull, arrLen, finish } from "./helpers";

var url = process.env.DATABASE_URL;
if (!url || url === "undefined") {
  url = "mysql://test:k7DRayxy%23ipTebbGE@webserver.skelpo.net:3306/test";
}

var prisma = createPrismaClient({ datasourceUrl: url });

console.log("=== test_bulk.ts ===");
console.log("");

try {
  prisma.$connect();

  // Ensure table exists
  prisma.$executeRaw(
    "CREATE TABLE IF NOT EXISTS NativeCurrencyPrice (" +
    "  id VARCHAR(36) NOT NULL," +
    "  chainId INT NOT NULL," +
    "  currency VARCHAR(255) NOT NULL," +
    "  usdPrice DECIMAL(36,18) NOT NULL," +
    "  createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)," +
    "  updatedAt DATETIME(3) NOT NULL," +
    "  PRIMARY KEY (id)," +
    "  UNIQUE KEY chainId_unique (chainId)," +
    "  INDEX idx_chainId (chainId)," +
    "  INDEX idx_updatedAt (updatedAt)" +
    ")"
  );

  // Cleanup
  prisma.$executeRaw("DELETE FROM NativeCurrencyPrice WHERE chainId >= 920001 AND chainId <= 920020");

  // ── createMany: basic batch insert ──
  console.log("createMany: basic batch insert");
  var batch: any[] = [];
  for (var i = 1; i <= 5; i++) {
    batch.push({
      id: "bulk-" + (920000 + i),
      chainId: 920000 + i,
      currency: "BULK-" + i,
      usdPrice: i * 10,
      updatedAt: "2026-01-15T10:00:00.000Z"
    });
  }
  var createResult = prisma.nativeCurrencyPrice.createMany({ data: batch });
  eq("createMany count", createResult.count, 5);

  // ── count: full range ──
  console.log("count: full range");
  var countAll = prisma.nativeCurrencyPrice.count({
    where: { chainId: { gte: 920001, lte: 920005 } }
  });
  eq("count all 5", countAll, 5);

  // ── count: with where filter ──
  console.log("count: with where filter");
  var countFiltered = prisma.nativeCurrencyPrice.count({
    where: { usdPrice: { gte: 30 }, chainId: { gte: 920001, lte: 920005 } }
  });
  eq("count filtered (gte 30)", countFiltered, 3);

  // ── count: empty result ──
  console.log("count: empty result");
  var countEmpty = prisma.nativeCurrencyPrice.count({
    where: { chainId: 999888 }
  });
  eq("count empty", countEmpty, 0);

  // ── createMany: skipDuplicates=false errors on duplicate @unique ──
  console.log("createMany: skipDuplicates=false on duplicate");
  var dupBatch: any[] = [
    { id: "bulk-920001-dup", chainId: 920001, currency: "DUP", usdPrice: 99, updatedAt: "2026-01-15T10:00:00.000Z" }
  ];
  var dupError = false;
  try {
    prisma.nativeCurrencyPrice.createMany({ data: dupBatch, skipDuplicates: false });
  } catch (e: any) {
    dupError = true;
  }
  ok("createMany skipDuplicates=false throws on duplicate", dupError);

  // ── createMany: skipDuplicates=true skips duplicates, inserts new ones ──
  console.log("createMany: skipDuplicates=true");
  var mixBatch: any[] = [
    { id: "bulk-920001-skip", chainId: 920001, currency: "SKIP", usdPrice: 99, updatedAt: "2026-01-15T10:00:00.000Z" },
    { id: "bulk-920006", chainId: 920006, currency: "BULK-6", usdPrice: 60, updatedAt: "2026-01-15T10:00:00.000Z" }
  ];
  var skipResult = prisma.nativeCurrencyPrice.createMany({ data: mixBatch, skipDuplicates: true });
  eq("createMany skipDuplicates=true count (1 new, 1 skipped)", skipResult.count, 1);

  // Verify the new one exists
  var newRecord = prisma.nativeCurrencyPrice.findUnique({ where: { chainId: 920006 } });
  isNotNull("skipDuplicates: new record exists", newRecord);
  eq("skipDuplicates: new record currency", newRecord ? newRecord.currency : null, "BULK-6");

  // ── updateMany: batch update ──
  console.log("updateMany: batch update");
  var updateResult = prisma.nativeCurrencyPrice.updateMany({
    where: { chainId: { gte: 920001, lte: 920003 } },
    data: { currency: "UPDATED" }
  });
  eq("updateMany count", updateResult.count, 3);

  // ── updateMany: verify persistence ──
  console.log("updateMany: verify persistence");
  var updatedRecords = prisma.nativeCurrencyPrice.findMany({
    where: { currency: "UPDATED", chainId: { gte: 920001, lte: 920005 } }
  });
  arrLen("updateMany persisted", updatedRecords, 3);

  // ── deleteMany: with where filter ──
  console.log("deleteMany: with where filter");
  var deleteResult = prisma.nativeCurrencyPrice.deleteMany({
    where: { chainId: { gte: 920004, lte: 920006 } }
  });
  eq("deleteMany count", deleteResult.count, 3);

  // ── deleteMany: verify records gone ──
  console.log("deleteMany: verify records gone");
  var afterDelete = prisma.nativeCurrencyPrice.findMany({
    where: { chainId: { gte: 920004, lte: 920006 } }
  });
  arrLen("deleteMany: records gone", afterDelete, 0);

  // Cleanup
  prisma.$executeRaw("DELETE FROM NativeCurrencyPrice WHERE chainId >= 920001 AND chainId <= 920020");
  prisma.$disconnect();
} catch (e: any) {
  console.log("UNEXPECTED ERROR: " + e);
}

finish();
