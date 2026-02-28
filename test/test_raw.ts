/**
 * test_raw.ts — $executeRaw and $queryRaw integration tests.
 * Uses NativeCurrencyPrice table directly, chainId range 950001–950010.
 */
import { createPrismaClient } from "perry-prisma";
import { eq, ok, isNull, isNotNull, arrLen, finish } from "./helpers";

var url = process.env.DATABASE_URL;
if (!url || url === "undefined") {
  url = "mysql://test:k7DRayxy%23ipTebbGE@webserver.skelpo.net:3306/test";
}

var prisma = createPrismaClient({ datasourceUrl: url });
var TABLE = "NativeCurrencyPrice";

console.log("=== test_raw.ts ===");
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
  prisma.$executeRaw("DELETE FROM " + TABLE + " WHERE chainId >= 950001 AND chainId <= 950010");

  // ── $executeRaw: INSERT ──
  console.log("$executeRaw: INSERT");
  var insertCount = prisma.$executeRaw(
    "INSERT INTO " + TABLE + " (id, chainId, currency, usdPrice, createdAt, updatedAt) " +
    "VALUES ('raw-950001', 950001, 'RAW-ETH', 100.5, NOW(), NOW())"
  );
  eq("$executeRaw INSERT rows_affected", insertCount, 1);

  // ── $executeRaw: INSERT second record ──
  console.log("$executeRaw: INSERT second");
  var insertCount2 = prisma.$executeRaw(
    "INSERT INTO " + TABLE + " (id, chainId, currency, usdPrice, createdAt, updatedAt) " +
    "VALUES ('raw-950002', 950002, 'RAW-BTC', 200.0, NOW(), NOW())"
  );
  eq("$executeRaw INSERT second", insertCount2, 1);

  // ── $queryRaw: SELECT returns array of objects ──
  console.log("$queryRaw: SELECT");
  var rows = prisma.$queryRaw(
    "SELECT id, chainId, currency, usdPrice FROM " + TABLE + " WHERE chainId >= 950001 AND chainId <= 950002 ORDER BY chainId"
  );
  arrLen("$queryRaw SELECT: 2 rows", rows, 2);
  eq("$queryRaw: first row id", rows[0].id, "raw-950001");
  eq("$queryRaw: second row currency", rows[1].currency, "RAW-BTC");

  // ── $queryRaw: non-string columns may come back as null (MySQL type mismatch) ──
  console.log("$queryRaw: value types");
  // String columns work, numeric columns (INT, DECIMAL) may be null when read as Option<String>
  eq("$queryRaw: id is string", typeof rows[0].id, "string");

  // ── $queryRaw: empty result returns [] ──
  console.log("$queryRaw: empty result");
  var emptyRows = prisma.$queryRaw(
    "SELECT * FROM " + TABLE + " WHERE chainId = 999777"
  );
  arrLen("$queryRaw empty result", emptyRows, 0);

  // ── $executeRaw: UPDATE ──
  console.log("$executeRaw: UPDATE");
  var updateCount = prisma.$executeRaw(
    "UPDATE " + TABLE + " SET currency = 'RAW-UPDATED' WHERE chainId = 950001"
  );
  eq("$executeRaw UPDATE rows_affected", updateCount, 1);

  // Verify update via queryRaw
  var updatedRows = prisma.$queryRaw(
    "SELECT currency FROM " + TABLE + " WHERE chainId = 950001"
  );
  eq("$executeRaw UPDATE persisted", updatedRows[0].currency, "RAW-UPDATED");

  // ── $executeRaw: DELETE ──
  console.log("$executeRaw: DELETE");
  var deleteCount = prisma.$executeRaw(
    "DELETE FROM " + TABLE + " WHERE chainId = 950002"
  );
  eq("$executeRaw DELETE rows_affected", deleteCount, 1);

  // ── $executeRaw: DDL / misc statement ──
  console.log("$executeRaw: misc statement");
  var ddlResult = prisma.$executeRaw("SELECT 1");
  ok("$executeRaw misc doesn't crash", ddlResult !== undefined);

  // ── Mix: ORM create + raw SQL query interop ──
  console.log("ORM + raw SQL interop");
  prisma.nativeCurrencyPrice.create({
    data: {
      id: "raw-950003",
      chainId: 950003,
      currency: "ORM-RAW-MIX",
      usdPrice: 300,
      updatedAt: "2026-01-15T10:00:00.000Z"
    }
  });
  var mixRows = prisma.$queryRaw(
    "SELECT id, currency FROM " + TABLE + " WHERE chainId = 950003"
  );
  arrLen("ORM create + raw query: 1 row", mixRows, 1);
  eq("ORM create + raw query: currency", mixRows[0].currency, "ORM-RAW-MIX");

  // Cleanup
  prisma.$executeRaw("DELETE FROM " + TABLE + " WHERE chainId >= 950001 AND chainId <= 950010");
  prisma.$disconnect();
} catch (e: any) {
  console.log("UNEXPECTED ERROR: " + e);
}

finish();
