/**
 * Shared test assertion utilities for perry-prisma integration tests.
 * Every test file imports these. Kept simple for Perry compatibility.
 */

export var failures = 0;
var passes = 0;

export function eq(label: string, actual: any, expected: any): void {
  var actualStr = JSON.stringify(actual);
  var expectedStr = JSON.stringify(expected);
  if (actualStr === expectedStr) {
    passes++;
    console.log("  PASS: " + label);
  } else {
    failures++;
    console.log("  FAIL: " + label + " — expected " + expectedStr + ", got " + actualStr);
  }
}

export function ok(label: string, condition: any): void {
  if (condition) {
    passes++;
    console.log("  PASS: " + label);
  } else {
    failures++;
    console.log("  FAIL: " + label + " — expected truthy, got " + JSON.stringify(condition));
  }
}

export function isNull(label: string, value: any): void {
  // Perry's null doesn't pass standard null checks, so use JSON representation
  var s = JSON.stringify(value);
  if (s.indexOf("null") === 0 && s.length === 4) {
    passes++;
    console.log("  PASS: " + label);
  } else if (value === null || value === undefined) {
    passes++;
    console.log("  PASS: " + label);
  } else {
    failures++;
    console.log("  FAIL: " + label + " — expected null, got " + s + " (typeof=" + typeof value + ")");
  }
}

export function isNotNull(label: string, value: any): void {
  if (value !== null && value !== undefined) {
    passes++;
    console.log("  PASS: " + label);
  } else {
    failures++;
    console.log("  FAIL: " + label + " — expected non-null");
  }
}

export function arrLen(label: string, arr: any[], expected: number): void {
  if (arr && arr.length === expected) {
    passes++;
    console.log("  PASS: " + label);
  } else {
    var got = arr ? arr.length : "not an array";
    failures++;
    console.log("  FAIL: " + label + " — expected length " + expected + ", got " + got);
  }
}

export function finish(): void {
  console.log("");
  console.log("Results: " + passes + " passed, " + failures + " failed");
  if (failures > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}
