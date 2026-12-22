import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { canTransitionBatchStatus } from "../src/modules/batch/batch.service.js";
import { checkOrderable } from "../src/modules/order/order.service.js";
import {
  dhakaDateKey,
  isHarvestExpired,
  startOfDhakaDay,
} from "../src/utils/harvestDate.js";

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

  test("allows the whole harvest day and rejects the next Dhaka day", () => {
    const harvest = new Date("2027-01-01T00:00:00.000Z");
    // 23:59:59 in Dhaka on the harvest day - still allowed.
    const lateOnHarvestDay = new Date("2027-01-01T17:59:59.999Z").getTime();
    // 00:00 in Dhaka the next day - too late.
    const nextDhakaDay = new Date("2027-01-01T18:00:00.000Z").getTime();

    assert.equal(checkOrderable({ ...batch, harvestDate: harvest }, 5, lateOnHarvestDay), null);
    assert.match(
      checkOrderable({ ...batch, harvestDate: harvest }, 5, nextDhakaDay)?.message ?? "",
      /harvest date has passed/
    );
  });
});

describe("harvest date in Asia/Dhaka", () => {
  const harvest = new Date("2027-01-01T00:00:00.000Z"); // 06:00 Dhaka on Jan 1

  test("before the harvest day is not expired", () => {
    assert.equal(isHarvestExpired(harvest, new Date("2026-12-31T23:00:00.000Z")), false);
  });

  test("the whole harvest day is still orderable", () => {
    assert.equal(isHarvestExpired(harvest, new Date("2027-01-01T00:00:00.000Z")), false);
    assert.equal(isHarvestExpired(harvest, new Date("2027-01-01T17:59:59.999Z")), false);
  });

  test("the next Dhaka day is expired", () => {
    assert.equal(isHarvestExpired(harvest, new Date("2027-01-01T18:00:00.000Z")), true);
    assert.equal(isHarvestExpired(harvest, new Date("2027-01-02T06:00:00.000Z")), true);
  });

  test("the Dhaka calendar day drives the key", () => {
    assert.equal(dhakaDateKey(new Date("2027-01-01T17:59:59.999Z")), "2027-01-01");
    assert.equal(dhakaDateKey(new Date("2027-01-01T18:00:00.000Z")), "2027-01-02");
  });

  test("startOfDhakaDay is 18:00 UTC of the previous day", () => {
    assert.equal(
      startOfDhakaDay(new Date("2027-01-01T17:59:59.999Z")).toISOString(),
      "2026-12-31T18:00:00.000Z"
    );
  });

  test("legacy missing dates stay usable", () => {
    assert.equal(isHarvestExpired(undefined), false);
    assert.equal(isHarvestExpired(null), false);
  });
});
