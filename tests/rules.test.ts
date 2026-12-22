import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { canTransitionBatchStatus } from "../src/modules/batch/batch.service.js";
import { checkOrderable } from "../src/modules/order/order.service.js";

describe("batch status transitions (BR-09)", () => {
  test("open can be dispatched or cancelled", () => {
    assert.equal(canTransitionBatchStatus("open", "dispatched"), true);
    assert.equal(canTransitionBatchStatus("open", "cancelled"), true);
  });

  test("dispatched can only be delivered", () => {
    assert.equal(canTransitionBatchStatus("dispatched", "delivered"), true);
    assert.equal(canTransitionBatchStatus("dispatched", "cancelled"), false);
    assert.equal(canTransitionBatchStatus("dispatched", "open"), false);
  });

  test("delivered and cancelled are final", () => {
    for (const next of ["open", "dispatched", "delivered", "cancelled"]) {
      assert.equal(canTransitionBatchStatus("delivered", next), false);
      assert.equal(canTransitionBatchStatus("cancelled", next), false);
    }
  });

  test("an unknown status has no transitions", () => {
    assert.equal(canTransitionBatchStatus("mystery", "delivered"), false);
  });
});

describe("order rules (BR-02 / BR-03)", () => {
  const now = Date.UTC(2026, 11, 22, 12);
  const DAY = 24 * 60 * 60 * 1000;

  const batch = {
    status: "open",
    harvestDate: new Date(now + DAY),
    minOrderKg: 5,
    availableKg: 20,
  };

  test("accepts a valid order at both boundaries", () => {
    assert.equal(checkOrderable(batch, 5, now), null);
    assert.equal(checkOrderable(batch, 20, now), null);
  });

  test("rejects below the minimum", () => {
    assert.match(checkOrderable(batch, 4, now)?.message ?? "", /at least 5 kg/);
  });

  test("rejects above the available kg", () => {
    assert.match(checkOrderable(batch, 21, now)?.message ?? "", /Only 20 kg left/);
  });

  test("rejects a decimal quantity", () => {
    assert.match(checkOrderable(batch, 5.5, now)?.message ?? "", /whole number/);
  });

  test("rejects a batch that is not open", () => {
    assert.equal(
      checkOrderable({ ...batch, status: "dispatched" }, 5, now)?.message,
      "This batch is not open for orders"
    );
  });

  test("rejects a passed harvest date but allows exactly now", () => {
    assert.match(
      checkOrderable({ ...batch, harvestDate: new Date(now - 1) }, 5, now)?.message ?? "",
      /harvest date has passed/
    );
    assert.equal(checkOrderable({ ...batch, harvestDate: new Date(now) }, 5, now), null);
  });
});
