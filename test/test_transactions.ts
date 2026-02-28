/**
 * test_transactions.ts — $transaction commit and rollback integration tests.
 * Uses NativeCurrencyPrice model, chainId range 940001–940010.
 *
 * NOTE: Perry can't dispatch method calls on `this` passed through callbacks,
 * so we use `prisma` (the outer variable) directly inside $transaction callbacks.
 * The module-level _txHandle in PrismaClient routes queries to the tx pool.
 */
import { createPrismaClient } from "perry-prisma";
import { eq, ok, isNull, isNotNull, arrLen, finish } from "./helpers";

var url = process.env.DATABASE_URL;
if (!url || url === "undefined") {
  url = "mysql://test:k7DRayxy%23ipTebbGE@webserver.skelpo.net:3306/test";
}

var prisma = createPrismaClient({ datasourceUrl: url });

console.log("=== test_transactions.ts ===");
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
  prisma.$executeRaw("DELETE FROM NativeCurrencyPrice WHERE chainId >= 940001 AND chainId <= 940010");

  // ── Commit: create inside $transaction, verify persisted after ──
  console.log("tx commit: create and verify");
  prisma.$transaction(function (tx) {
    prisma.$executeRaw(
      "INSERT INTO NativeCurrencyPrice (id, chainId, currency, usdPrice, createdAt, updatedAt) " +
      "VALUES ('tx-940001', 940001, 'TX-COMMIT', 100, NOW(), NOW())"
    );
  });
  var committed = prisma.nativeCurrencyPrice.findUnique({ where: { chainId: 940001 } });
  isNotNull("tx commit: record persisted", committed);
  eq("tx commit: currency", committed ? committed.currency : null, "TX-COMMIT");

  // ── Rollback on throw: create + throw, verify NOT persisted ──
  console.log("tx rollback: create + throw");
  var rollbackError: any = null;
  try {
    prisma.$transaction(function (tx) {
      prisma.nativeCurrencyPrice.create({
        data: {
          id: "tx-940002",
          chainId: 940002,
          currency: "TX-ROLLBACK",
          usdPrice: 200,
          updatedAt: "2026-01-15T10:00:00.000Z"
        }
      });
      throw new Error("intentional rollback");
    });
  } catch (e: any) {
    rollbackError = e;
  }
  ok("tx rollback: error caught", rollbackError !== null);
  var rolledBack = prisma.nativeCurrencyPrice.findUnique({ where: { chainId: 940002 } });
  isNull("tx rollback: record NOT persisted", rolledBack);

  // ── Multiple operations: 3 creates in one $transaction ──
  console.log("tx multi-op: 3 creates");
  prisma.$transaction(function (tx) {
    prisma.nativeCurrencyPrice.create({
      data: { id: "tx-940003", chainId: 940003, currency: "TX-M1", usdPrice: 10, updatedAt: "2026-01-15T10:00:00.000Z" }
    });
    prisma.nativeCurrencyPrice.create({
      data: { id: "tx-940004", chainId: 940004, currency: "TX-M2", usdPrice: 20, updatedAt: "2026-01-15T10:00:00.000Z" }
    });
    prisma.nativeCurrencyPrice.create({
      data: { id: "tx-940005", chainId: 940005, currency: "TX-M3", usdPrice: 30, updatedAt: "2026-01-15T10:00:00.000Z" }
    });
  });
  var multiCount = prisma.nativeCurrencyPrice.count({
    where: { chainId: { gte: 940003, lte: 940005 } }
  });
  eq("tx multi-op: all 3 persisted", multiCount, 3);

  // ── Create in tx, read after commit ──
  console.log("tx create + read after commit");
  prisma.$transaction(function (tx) {
    prisma.nativeCurrencyPrice.create({
      data: { id: "tx-940006", chainId: 940006, currency: "TX-RAW", usdPrice: 60, updatedAt: "2026-01-15T10:00:00.000Z" }
    });
  });
  var afterTxCreate = prisma.nativeCurrencyPrice.findUnique({ where: { chainId: 940006 } });
  isNotNull("tx create + read after commit: found", afterTxCreate);
  eq("tx create + read after commit: currency", afterTxCreate ? afterTxCreate.currency : null, "TX-RAW");

  // ── Error propagation: thrown error re-thrown to caller ──
  console.log("tx error propagation");
  var propagatedMsg = "";
  try {
    prisma.$transaction(function (tx) {
      throw new Error("custom tx error");
    });
  } catch (e: any) {
    propagatedMsg = e.message;
  }
  eq("tx error propagation", propagatedMsg, "custom tx error");

  // ── Update + rollback: verify original value restored ──
  console.log("tx update + rollback");
  prisma.nativeCurrencyPrice.create({
    data: { id: "tx-940007", chainId: 940007, currency: "ORIGINAL", usdPrice: 77, updatedAt: "2026-01-15T10:00:00.000Z" }
  });
  try {
    prisma.$transaction(function (tx) {
      prisma.nativeCurrencyPrice.update({
        where: { chainId: 940007 },
        data: { currency: "CHANGED" }
      });
      throw new Error("rollback update");
    });
  } catch (e: any) {
    // expected
  }
  var afterRollback = prisma.nativeCurrencyPrice.findUnique({ where: { chainId: 940007 } });
  eq("tx update rollback: original value restored", afterRollback ? afterRollback.currency : null, "ORIGINAL");

  // Cleanup
  prisma.$executeRaw("DELETE FROM NativeCurrencyPrice WHERE chainId >= 940001 AND chainId <= 940010");
  prisma.$disconnect();
} catch (e: any) {
  console.log("UNEXPECTED ERROR: " + e);
}

finish();
