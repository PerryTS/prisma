import { createPrismaClient } from "perry-prisma";
import { eq, ok, isNull, isNotNull, arrLen, finish } from "./helpers";

var url = process.env.DATABASE_URL;
if (!url || url === "undefined") {
  url = "mysql://test:k7DRayxy%23ipTebbGE@webserver.skelpo.net:3306/test";
}

var prisma = createPrismaClient({ datasourceUrl: url });

console.log("=== test_filters.ts ===");
console.log("");

try {
  prisma.$connect();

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
  prisma.$executeRaw("DELETE FROM NativeCurrencyPrice WHERE chainId >= 910001 AND chainId <= 910005");

  // Setup: 5 records with known values
  prisma.nativeCurrencyPrice.create({ data: { id: "flt-001", chainId: 910001, currency: "ALPHA", usdPrice: 10, updatedAt: "2026-01-01T00:00:00.000Z" } });
  prisma.nativeCurrencyPrice.create({ data: { id: "flt-002", chainId: 910002, currency: "BETA", usdPrice: 20, updatedAt: "2026-01-02T00:00:00.000Z" } });
  prisma.nativeCurrencyPrice.create({ data: { id: "flt-003", chainId: 910003, currency: "GAMMA", usdPrice: 30, updatedAt: "2026-01-03T00:00:00.000Z" } });
  prisma.nativeCurrencyPrice.create({ data: { id: "flt-004", chainId: 910004, currency: "DELTA", usdPrice: 40, updatedAt: "2026-01-04T00:00:00.000Z" } });
  prisma.nativeCurrencyPrice.create({ data: { id: "flt-005", chainId: 910005, currency: "EPSILON", usdPrice: 50, updatedAt: "2026-01-05T00:00:00.000Z" } });

  // equals (explicit)
  console.log("filter: equals");
  var r1 = prisma.nativeCurrencyPrice.findMany({ where: { currency: { equals: "ALPHA" } } });
  arrLen("equals returns 1 result", r1, 1);
  eq("equals correct record", r1[0].chainId, 910001);

  // implicit equals
  console.log("filter: implicit equals");
  var r2 = prisma.nativeCurrencyPrice.findMany({ where: { currency: "BETA" } });
  arrLen("implicit equals returns 1", r2, 1);
  eq("implicit equals correct record", r2[0].chainId, 910002);

  // not
  console.log("filter: not");
  var r3 = prisma.nativeCurrencyPrice.findMany({ where: { currency: { not: "ALPHA" }, chainId: { gte: 910001, lte: 910005 } } });
  arrLen("not excludes ALPHA", r3, 4);

  // gt
  console.log("filter: gt");
  var r4 = prisma.nativeCurrencyPrice.findMany({ where: { usdPrice: { gt: 30 }, chainId: { gte: 910001, lte: 910005 } } });
  arrLen("gt 30 returns 2", r4, 2);

  // gte
  console.log("filter: gte");
  var r5 = prisma.nativeCurrencyPrice.findMany({ where: { usdPrice: { gte: 30 }, chainId: { gte: 910001, lte: 910005 } } });
  arrLen("gte 30 returns 3", r5, 3);

  // lt
  console.log("filter: lt");
  var r6 = prisma.nativeCurrencyPrice.findMany({ where: { usdPrice: { lt: 30 }, chainId: { gte: 910001, lte: 910005 } } });
  arrLen("lt 30 returns 2", r6, 2);

  // lte
  console.log("filter: lte");
  var r7 = prisma.nativeCurrencyPrice.findMany({ where: { usdPrice: { lte: 30 }, chainId: { gte: 910001, lte: 910005 } } });
  arrLen("lte 30 returns 3", r7, 3);

  // in
  console.log("filter: in");
  var r8 = prisma.nativeCurrencyPrice.findMany({ where: { chainId: { in: [910001, 910003, 910005] } } });
  arrLen("in [910001,910003,910005] returns 3", r8, 3);

  // in: empty array → 0 results
  console.log("filter: in empty array");
  var r8b = prisma.nativeCurrencyPrice.findMany({ where: { chainId: { in: [] } } });
  arrLen("in [] returns 0", r8b, 0);

  // notIn
  console.log("filter: notIn");
  var r9 = prisma.nativeCurrencyPrice.findMany({ where: { chainId: { notIn: [910001, 910002], gte: 910001, lte: 910005 } } });
  arrLen("notIn [910001,910002] returns 3", r9, 3);

  // contains
  console.log("filter: contains");
  var r10 = prisma.nativeCurrencyPrice.findMany({ where: { currency: { contains: "PH" }, chainId: { gte: 910001, lte: 910005 } } });
  arrLen("contains 'PH' matches ALPHA", r10, 1);
  eq("contains correct record", r10[0].currency, "ALPHA");

  // startsWith
  console.log("filter: startsWith");
  var r11 = prisma.nativeCurrencyPrice.findMany({ where: { currency: { startsWith: "GAM" }, chainId: { gte: 910001, lte: 910005 } } });
  arrLen("startsWith GAM returns 1", r11, 1);
  eq("startsWith correct record", r11[0].currency, "GAMMA");

  // endsWith
  console.log("filter: endsWith");
  var r12 = prisma.nativeCurrencyPrice.findMany({ where: { currency: { endsWith: "TA" }, chainId: { gte: 910001, lte: 910005 } } });
  arrLen("endsWith TA returns 2", r12, 2);

  // AND
  console.log("filter: AND");
  var r13 = prisma.nativeCurrencyPrice.findMany({ where: { AND: [{ usdPrice: { gte: 20 } }, { usdPrice: { lte: 40 } }, { chainId: { gte: 910001, lte: 910005 } }] } });
  arrLen("AND gte 20 AND lte 40 returns 3", r13, 3);

  // OR
  console.log("filter: OR");
  var r14 = prisma.nativeCurrencyPrice.findMany({ where: { OR: [{ currency: "ALPHA" }, { currency: "EPSILON" }], chainId: { gte: 910001, lte: 910005 } } });
  arrLen("OR ALPHA or EPSILON returns 2", r14, 2);

  // NOT
  console.log("filter: NOT");
  var r15 = prisma.nativeCurrencyPrice.findMany({ where: { NOT: { currency: "ALPHA" }, chainId: { gte: 910001, lte: 910005 } } });
  arrLen("NOT ALPHA returns 4", r15, 4);

  // Combined operators on same field
  console.log("filter: combined operators");
  var r16 = prisma.nativeCurrencyPrice.findMany({ where: { usdPrice: { gte: 20, lte: 40 }, chainId: { gte: 910001, lte: 910005 } } });
  arrLen("gte 20 AND lte 40 returns 3", r16, 3);

  // Cleanup
  prisma.$executeRaw("DELETE FROM NativeCurrencyPrice WHERE chainId >= 910001 AND chainId <= 910005");
  prisma.$disconnect();
} catch (e: any) {
  console.log("UNEXPECTED ERROR: " + e);
}

finish();
