import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { NextFunction, Request, Response } from "express";
import jwt, { type SignOptions } from "jsonwebtoken";

// verifyToken reads JWT_SECRET through config/env when it runs. Set it before
// importing the middleware so the test never needs the real .env.
process.env.JWT_SECRET = "test-secret";

const { verifyToken } = await import("../src/middlewares/verifyToken.js");

type MockResponse = {
  statusCode: number;
  body: unknown;
  status: (code: number) => MockResponse;
  json: (payload: unknown) => MockResponse;
};

const makeRes = (): MockResponse => {
  const res: MockResponse = {
    statusCode: 200,
    body: undefined,
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(payload) {
      res.body = payload;
      return res;
    },
  };
  return res;
};

const run = (authorization?: string) => {
  const req = { headers: authorization ? { authorization } : {} } as unknown as Request;
  const res = makeRes();
  let nextCalled = false;

  verifyToken(req, res as unknown as Response, (() => {
    nextCalled = true;
  }) as NextFunction);

  return { req, res, nextCalled };
};

const sign = (
  payload: object,
  secret = "test-secret",
  expiresIn: SignOptions["expiresIn"] = "1h"
) => jwt.sign(payload, secret, { expiresIn });

describe("verifyToken", () => {
  test("accepts a valid bearer token and exposes only the email", () => {
    const { req, res, nextCalled } = run(
      `Bearer ${sign({ email: "buyer@example.com", role: "admin" })}`
    );

    assert.equal(nextCalled, true);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(req.user, { email: "buyer@example.com" });
  });

  test("rejects a missing header", () => {
    const { res, nextCalled } = run();

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
    assert.deepEqual(res.body, { success: false, message: "Unauthorized: token missing" });
  });

  test("rejects a malformed header", () => {
    const { res, nextCalled } = run("Token abc");

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
  });

  test("rejects an invalid token", () => {
    const { res, nextCalled } = run("Bearer not-a-jwt");

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
  });

  test("rejects a token signed with another secret", () => {
    const { res, nextCalled } = run(`Bearer ${sign({ email: "evil@example.com" }, "other-secret")}`);

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
  });

  test("rejects an expired token", () => {
    const expired = jwt.sign(
      { email: "buyer@example.com", exp: Math.floor(Date.now() / 1000) - 60 },
      "test-secret"
    );
    const { res, nextCalled } = run(`Bearer ${expired}`);

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
  });
});
