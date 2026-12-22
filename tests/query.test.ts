import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { paginationMeta, parseEnum, parsePagination } from "../src/utils/query.js";

describe("parsePagination", () => {
  test("uses the endpoint defaults", () => {
    assert.deepEqual(parsePagination({}, { limit: 9 }), { page: 1, limit: 9 });
  });

  test("accepts positive integers", () => {
    assert.deepEqual(parsePagination({ page: "2", limit: "15" }), { page: 2, limit: 15 });
  });

  test("caps the limit at 50", () => {
    assert.equal(parsePagination({ limit: "500" }).limit, 50);
  });

  for (const value of ["-5", "0", "2.5", "abc", "1e2", ""]) {
    test(`rejects limit=${JSON.stringify(value)}`, () => {
      assert.throws(() => parsePagination({ limit: value }), /limit must be a positive integer/);
    });
  }

  for (const value of ["-3", "0", "1.5", "abc"]) {
    test(`rejects page=${value}`, () => {
      assert.throws(() => parsePagination({ page: value }), /page must be a positive integer/);
    });
  }
});

describe("parseEnum", () => {
  const statuses = ["VALID", "FAILED", "CANCELLED"] as const;

  test("accepts an allowed value", () => {
    assert.equal(parseEnum("VALID", statuses, "status"), "VALID");
  });

  test("treats missing and empty as no filter", () => {
    assert.equal(parseEnum(undefined, statuses, "status"), undefined);
    assert.equal(parseEnum("", statuses, "status"), undefined);
  });

  test("rejects an unknown value", () => {
    assert.throws(
      () => parseEnum("valid", statuses, "status"),
      /status must be one of: VALID, FAILED, CANCELLED/
    );
  });
});

describe("paginationMeta", () => {
  test("computes the page count", () => {
    assert.deepEqual(paginationMeta(21, 3, 10), { total: 21, page: 3, totalPages: 3 });
  });

  test("handles an empty list", () => {
    assert.deepEqual(paginationMeta(0, 1, 10), { total: 0, page: 1, totalPages: 0 });
  });
});
