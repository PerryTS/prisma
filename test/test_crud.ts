import { createPrismaClient } from "perry-prisma";
import { eq, ok, isNull, isNotNull, arrLen, finish } from "./helpers";

var url = process.env.DATABASE_URL;
if (!url || url === "undefined") {
  url = "mysql://test:k7DRayxy%23ipTebbGE@webserver.skelpo.net:3306/test";
}

var prisma = createPrismaClient({ datasourceUrl: url });

console.log("=== test_crud.ts ===");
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

  // Cleanup test data
  prisma.$executeRaw("DELETE FROM NativeCurrencyPrice WHERE chainId >= 900001 AND chainId <= 900010");

  // create: basic record, verify all returned fields
  console.log("create: basic record");
  var r1 = prisma.nativeCurrencyPrice.create({
    data: {
      id: "crud-001",
      chainId: 900001,
      currency: "ETH",
      usdPrice: 3500.25,
      updatedAt: "2026-01-15T10:00:00.000Z"
    }
  });
  eq("create returns object with id", r1.id, "crud-001");
  eq("create returns correct chainId", r1.chainId, 900001);
  eq("create returns correct currency", r1.currency, "ETH");
  ok("create returns usdPrice as number", typeof r1.usdPrice === "number");

  // create: verify createdAt populated by DB default
  console.log("create: verify createdAt");
  isNotNull("createdAt is populated", r1.createdAt);

  // findMany: with where filter, verify array result
  console.log("findMany: with where filter");
  var r3 = prisma.nativeCurrencyPrice.findMany({ where: { chainId: 900001 } });
  arrLen("findMany returns array with 1 result", r3, 1);
  eq("findMany result has correct id", r3[0].id, "crud-001");

  // findMany: empty result returns []
  console.log("findMany: empty result");
  var r4 = prisma.nativeCurrencyPrice.findMany({ where: { chainId: 900099 } });
  arrLen("findMany returns empty array", r4, 0);

  // findFirst: returns single object (not array), or null for no match
  console.log("findFirst: returns single object");
  var r5 = prisma.nativeCurrencyPrice.findFirst({ where: { chainId: 900001 } });
  isNotNull("findFirst returns object", r5);
  eq("findFirst result has correct id", r5 ? r5.id : null, "crud-001");

  console.log("findFirst: null for no match");
  var r5b = prisma.nativeCurrencyPrice.findFirst({ where: { chainId: 900099 } });
  isNull("findFirst returns null for no match", r5b);

  // findUnique: by unique field, returns record or null
  console.log("findUnique: by unique field");
  var r6 = prisma.nativeCurrencyPrice.findUnique({ where: { chainId: 900001 } });
  isNotNull("findUnique returns record", r6);
  eq("findUnique result has correct id", r6 ? r6.id : null, "crud-001");

  console.log("findUnique: null for no match");
  var r6b = prisma.nativeCurrencyPrice.findUnique({ where: { chainId: 900099 } });
  isNull("findUnique returns null for no match", r6b);

  // update: modify field, verify returned record + persistence via re-fetch
  console.log("update: modify field");
  var r7 = prisma.nativeCurrencyPrice.update({
    where: { chainId: 900001 },
    data: { currency: "WETH" }
  });
  eq("update returns record with new currency", r7.currency, "WETH");

  console.log("update: verify persistence");
  var r7b = prisma.nativeCurrencyPrice.findUnique({ where: { chainId: 900001 } });
  eq("re-fetched record has updated currency", r7b ? r7b.currency : null, "WETH");

  // delete: returns deleted record, verify gone afterwards
  console.log("delete: returns deleted record");
  prisma.nativeCurrencyPrice.create({
    data: {
      id: "crud-del-001",
      chainId: 900002,
      currency: "BTC",
      usdPrice: 100000,
      updatedAt: "2026-01-15T10:00:00.000Z"
    }
  });
  var r8 = prisma.nativeCurrencyPrice.delete({ where: { chainId: 900002 } });
  eq("delete returns record with correct id", r8.id, "crud-del-001");

  console.log("delete: verify record gone");
  var r8b = prisma.nativeCurrencyPrice.findUnique({ where: { chainId: 900002 } });
  isNull("deleted record is gone", r8b);

  // upsert: create path (record doesn't exist) -> creates
  console.log("upsert: create path");
  var r10 = prisma.nativeCurrencyPrice.upsert({
    where: { chainId: 900003 },
    create: {
      id: "crud-ups-001",
      chainId: 900003,
      currency: "SOL",
      usdPrice: 180,
      updatedAt: "2026-01-15T10:00:00.000Z"
    },
    update: { currency: "SOL-UPDATED" }
  });
  eq("upsert create: correct id", r10.id, "crud-ups-001");
  eq("upsert create: correct currency", r10.currency, "SOL");

  // upsert: update path (record exists) -> updates
  console.log("upsert: update path");
  var r11 = prisma.nativeCurrencyPrice.upsert({
    where: { chainId: 900003 },
    create: {
      id: "crud-ups-002",
      chainId: 900003,
      currency: "DONTUSE",
      usdPrice: 999,
      updatedAt: "2026-01-15T10:00:00.000Z"
    },
    update: { currency: "SOL-UPDATED" }
  });
  eq("upsert update: same id", r11.id, "crud-ups-001");
  eq("upsert update: updated currency", r11.currency, "SOL-UPDATED");

  // Cleanup
  prisma.$executeRaw("DELETE FROM NativeCurrencyPrice WHERE chainId >= 900001 AND chainId <= 900010");
  prisma.$disconnect();
} catch (e: any) {
  console.log("UNEXPECTED ERROR: " + e);
}

finish();
