#!/bin/bash
# Runs all perry-prisma integration test files and reports results.
# Usage: DATABASE_URL=mysql://user:pass@host:3306/db ./test/run_all.sh

set -o pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

cd "$PROJECT_DIR"

TESTS=(
  "test/test_crud.ts"
  "test/test_raw.ts"
  "test/test_filters.ts"
  "test/test_bulk.ts"
  "test/test_pagination.ts"
  "test/test_transactions.ts"
  "test/test_errors.ts"
)

passed=0
failed=0
failed_names=""

echo "========================================"
echo " perry-prisma integration tests"
echo "========================================"
echo ""

for test_file in "${TESTS[@]}"; do
  test_name="$(basename "$test_file" .ts)"
  echo "--- Compiling: $test_file ---"
  if ! perry compile "$test_file" 2>/dev/null; then
    echo "  COMPILE FAILED: $test_file"
    failed=$((failed + 1))
    failed_names="$failed_names  $test_file (compile error)\n"
    echo ""
    continue
  fi

  echo "--- Running: $test_name ---"
  if ./"$test_name"; then
    passed=$((passed + 1))
  else
    failed=$((failed + 1))
    failed_names="$failed_names  $test_file\n"
  fi
  echo ""
done

echo "========================================"
echo " Summary: $passed passed, $failed failed (${#TESTS[@]} total)"
echo "========================================"

if [ $failed -gt 0 ]; then
  echo ""
  echo "Failed:"
  echo -e "$failed_names"
  exit 1
fi

exit 0
