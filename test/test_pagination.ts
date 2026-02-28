/**
 * test_pagination.ts — take, skip, orderBy, select integration tests.
 * Uses NativeCurrencyPrice model, chainId range 930001–930010.
 */
import { createPrismaClient } from "perry-prisma";
import { eq, ok, isNull, isNotNull, arrLen, finish } from "./helpers";

var url = process.env.DATABASE_URL;
if (!url || url === "undefined") {
  url = "mysql://test:k7DRayxy%23ipTebbGE@webserver.skelpo.net:3306/test";
}

var prisma = createPrismaClient({ datasourceUrl: url });

console.log("=== test_pagination.ts ===");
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
  prisma.$executeRaw("DELETE FROM NativeCurrencyPrice WHERE chainId >= 930001 AND chainId <= 930010");

  // Setup: 10 records with sequential usdPrice 10–100
  for (var i = 1; i <= 10; i++) {
    prisma.nativeCurrencyPrice.create({
      data: {
        id: "page-" + (930000 + i),
        chainId: 930000 + i,
        currency: "PAGE-" + i,
        usdPrice: i * 10,
        updatedAt: "2026-01-15T10:00:00.000Z"
      }
    });
  }

  // ── take: limit result count ──
  console.log("take: limit result count");
  var r1 = prisma.nativeCurrencyPrice.findMany({
    where: { chainId: { gte: 930001, lte: 930010 } },
    take: 3
  });
  arrLen("take 3", r1, 3);

  // ── skip: offset results ──
  console.log("skip: offset results");
  var r2 = prisma.nativeCurrencyPrice.findMany({
    where: { chainId: { gte: 930001, lte: 930010 } },
    skip: 7
  });
  arrLen("skip 7 (3 remaining)", r2, 3);

  // ── take + skip: pagination window ──
  console.log("take + skip: pagination window");
  var r3 = prisma.nativeCurrencyPrice.findMany({
    where: { chainId: { gte: 930001, lte: 930010 } },
    skip: 2,
    take: 3
  });
  arrLen("skip 2 take 3", r3, 3);

  // ── orderBy asc ──
  console.log("orderBy: asc");
  var r4 = prisma.nativeCurrencyPrice.findMany({
    where: { chainId: { gte: 930001, lte: 930010 } },
    orderBy: { usdPrice: "asc" }
  });
  arrLen("orderBy asc: all 10", r4, 10);
  eq("orderBy asc: first usdPrice", r4[0].usdPrice, 10);
  eq("orderBy asc: last usdPrice", r4[9].usdPrice, 100);

  // ── orderBy desc ──
  console.log("orderBy: desc");
  var r5 = prisma.nativeCurrencyPrice.findMany({
    where: { chainId: { gte: 930001, lte: 930010 } },
    orderBy: { usdPrice: "desc" }
  });
  eq("orderBy desc: first usdPrice", r5[0].usdPrice, 100);
  eq("orderBy desc: last usdPrice", r5[9].usdPrice, 10);

  // ── orderBy + take: top-N query ──
  console.log("orderBy + take: top-N");
  var r6 = prisma.nativeCurrencyPrice.findMany({
    where: { chainId: { gte: 930001, lte: 930010 } },
    orderBy: { usdPrice: "desc" },
    take: 3
  });
  arrLen("orderBy desc + take 3", r6, 3);
  eq("top-3 first", r6[0].usdPrice, 100);
  eq("top-3 last", r6[2].usdPrice, 80);

  // ── orderBy + skip + take: paginated sorted ──
  console.log("orderBy + skip + take: paginated sorted");
  var r7 = prisma.nativeCurrencyPrice.findMany({
    where: { chainId: { gte: 930001, lte: 930010 } },
    orderBy: { usdPrice: "asc" },
    skip: 3,
    take: 3
  });
  arrLen("orderBy asc skip 3 take 3", r7, 3);
  eq("paginated sorted: first", r7[0].usdPrice, 40);
  eq("paginated sorted: last", r7[2].usdPrice, 60);

  // ── orderBy array format ──
  console.log("orderBy: array format");
  var r8 = prisma.nativeCurrencyPrice.findMany({
    where: { chainId: { gte: 930001, lte: 930010 } },
    orderBy: [{ currency: "asc" }]
  });
  arrLen("orderBy array format returns all 10", r8, 10);

  // ── select: field projection ──
  console.log("select: field projection");
  var r9 = prisma.nativeCurrencyPrice.findMany({
    where: { chainId: { gte: 930001, lte: 930010 } },
    select: { id: true, chainId: true },
    take: 1
  });
  arrLen("select projection: 1 result", r9, 1);
  isNotNull("select: id present", r9[0].id);
  isNotNull("select: chainId present", r9[0].chainId);

  // ── findFirst + orderBy desc: returns highest ──
  console.log("findFirst + orderBy desc");
  var r10 = prisma.nativeCurrencyPrice.findFirst({
    where: { chainId: { gte: 930001, lte: 930010 } },
    orderBy: { usdPrice: "desc" }
  });
  isNotNull("findFirst + orderBy desc", r10);
  eq("findFirst + orderBy desc: highest price", r10 ? r10.usdPrice : null, 100);

  // ── findFirst + orderBy asc: returns lowest ──
  console.log("findFirst + orderBy asc");
  var r11 = prisma.nativeCurrencyPrice.findFirst({
    where: { chainId: { gte: 930001, lte: 930010 } },
    orderBy: { usdPrice: "asc" }
  });
  eq("findFirst + orderBy asc: lowest price", r11 ? r11.usdPrice : null, 10);

  // Cleanup
  prisma.$executeRaw("DELETE FROM NativeCurrencyPrice WHERE chainId >= 930001 AND chainId <= 930010");
  prisma.$disconnect();
} catch (e: any) {
  console.log("UNEXPECTED ERROR: " + e);
}

finish();
