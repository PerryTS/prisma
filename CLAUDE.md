# CLAUDE.md

## Project Overview

perry-prisma is a native Perry implementation of Prisma ORM. It replaces `@prisma/client` with a Rust FFI backend using sqlx + MySQL. Perry is a TypeScript-to-native compiler (NOT Node/Bun/Deno).

## Key Commands

```bash
# Compile a file
perry compile <file>.ts

# Run tests
DATABASE_URL=mysql://test:k7DRayxy%23ipTebbGE@webserver.skelpo.net:3306/test ./test/run_all.sh

# Run a single test
perry compile test/test_crud.ts && DATABASE_URL=... ./test_crud
```

## Architecture

- `src/index.ts` — PrismaClient, ModelClient, FFI declarations, all types
- `native/src/lib.rs` — Rust FFI: 5 synchronous functions (connect, disconnect, execute, transaction_begin, transaction_end)
- `native/build.rs` — Reads `schema.prisma` at compile time, generates model metadata
- `package.json` — FFI function signatures in `perry.nativeLibrary`
- `test/` — 7 integration test suites + helpers + runner script

## Perry Compiler Limitations (must follow these)

- **No async/await**: All FFI and methods must be synchronous
- **No `const`/`let`**: Use `var` for all declarations
- **No `??` chaining**: Use explicit `if/else`
- **No `args || {}`**: Use `args ? args : {}`
- **No `private readonly` constructor params**: Use explicit field assignment
- **No `JSON.parse` with reviver**: Plain `JSON.parse` only
- **Null is non-standard**: `=== null` fails; use `JSON.stringify(x) === "null"`
- **Method calls on callback params are silently dropped**: Use module-level state (see `_txHandle` pattern in `$transaction`)
- **No complex destructuring, rest/spread, or `.map/.filter/.reduce`**

## Transaction Design

Transactions use a module-level `_txHandle` variable instead of passing a transaction client through callbacks (Perry drops method calls on `this` passed through callbacks). Inside a `$transaction` callback, use the original `prisma` variable directly -- all query methods check `_txHandle` and route through the transaction pool automatically.

## Test Data Isolation

Each test file uses a distinct chainId range on the NativeCurrencyPrice model:
- test_crud: 900001-900010
- test_filters: 910001-910005
- test_bulk: 920001-920020
- test_pagination: 930001-930010
- test_transactions: 940001-940010
- test_raw: 950001-950010
- test_errors: 960001-960010
