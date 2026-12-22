import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  isMissingCheckoutSession,
  isTransactionUnsupported,
} from "../src/utils/stripeError.js";

describe("isMissingCheckoutSession", () => {
  test("recognizes resource_missing", () => {
    assert.equal(isMissingCheckoutSession({ code: "resource_missing" }), true);
  });

  test("recognizes a 404 invalid-request error", () => {
    assert.equal(
      isMissingCheckoutSession({ type: "StripeInvalidRequestError", statusCode: 404 }),
      true
    );
  });

  test("does not swallow other Stripe errors", () => {
    assert.equal(
      isMissingCheckoutSession({ type: "StripeAuthenticationError", statusCode: 401 }),
      false
    );
    assert.equal(
      isMissingCheckoutSession({ type: "StripeInvalidRequestError", statusCode: 400 }),
      false
    );
    assert.equal(isMissingCheckoutSession(new Error("network")), false);
    assert.equal(isMissingCheckoutSession(undefined), false);
  });
});

describe("isTransactionUnsupported", () => {
  test("recognizes the standalone-server code", () => {
    assert.equal(isTransactionUnsupported({ code: 20 }), true);
  });

  test("recognizes the driver message", () => {
    assert.equal(
      isTransactionUnsupported(
        new Error("Transaction numbers are only allowed on a replica set member or mongos")
      ),
      true
    );
  });

  test("leaves real errors alone", () => {
    assert.equal(isTransactionUnsupported({ code: 11000 }), false);
    assert.equal(isTransactionUnsupported(new Error("connection reset")), false);
  });
});
