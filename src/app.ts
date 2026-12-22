/// <reference path="./types/express.d.ts" />
// The reference above is explicit on purpose: the Request.user declaration
// must be part of every build, even one that type-checks from the entry file
// instead of the tsconfig "include" (as Vercel does).

import cors from "cors";
import express from "express";
import { env } from "./config/env.js";
import { ensureDatabase } from "./middlewares/ensureDatabase.js";
import { errorHandler } from "./middlewares/errorHandler.js";
import { rateLimit } from "./middlewares/rateLimit.js";
import { securityHeaders } from "./middlewares/securityHeaders.js";
import { orderRoutes } from "./modules/order/order.routes.js";
import { stripeWebhookHandler } from "./modules/payment/payment.controller.js";
import { paymentRoutes, adminPaymentRoutes } from "./modules/payment/payment.routes.js";
import { cropRoutes, adminCropRoutes } from "./modules/crop/crop.routes.js";
import { adminRoutes } from "./modules/admin/admin.routes.js";
import { aiRoutes } from "./modules/ai/ai.routes.js";
import { batchRoutes, adminBatchRoutes } from "./modules/batch/batch.routes.js";
import { operatorRoutes } from "./modules/operator/operator.routes.js";
import { adminUserRoutes, userRoutes, userStatsRoutes } from "./modules/user/user.routes.js";
import { uploadRoutes } from "./modules/upload/upload.routes.js";

export const app = express();

// Deployed behind Vercel's proxy: trust exactly one hop so req.ip is the real
// client address (used by the rate limiter) instead of the proxy's.
app.set("trust proxy", 1);
// Do not advertise the framework in every response.
app.disable("x-powered-by");

// Security headers on every response (nosniff, frame deny, CSP, HSTS on https).
app.use(securityHeaders);

// Allow only the known Next.js origins to call this API:
// CLIENT_URL, CORS_ORIGINS (comma-separated) and the documented dev origins,
// all normalized in env.ts (no trailing slash). Unknown origins are rejected
// explicitly before they can reach a route - there is never a wildcard.
// Requests without an Origin (curl, Stripe webhooks) are not browser CORS.
app.use((req, res, next) => {
  const origin = req.headers.origin;

  if (origin && !env.CORS_ORIGINS.includes(origin)) {
    res.status(403).json({ success: false, message: "Origin not allowed" });
    return;
  }

  next();
});

// Add the CORS headers for the allowed origins (and answer preflights).
// credentials: true keeps cookies working.
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || env.CORS_ORIGINS.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
  })
);

// Stripe needs the RAW request body to verify the webhook signature,
// so this one route must be registered BEFORE express.json().
// It also touches the database, so the connection guard runs first.
app.post(
  "/api/payments/webhook",
  express.raw({ type: "application/json" }),
  ensureDatabase,
  stripeWebhookHandler
);

// Rate limits (per client IP, in-memory). The Stripe webhook above is
// deliberately NOT limited: a dropped Stripe retry would lose a payment.
// The general bucket counts every API call; the specific ones are stricter.
const RATE_WINDOW_MS = 10 * 60 * 1000;

app.use("/api", rateLimit({ name: "api", windowMs: RATE_WINDOW_MS, max: 400 }));
app.use(
  "/api/ai",
  rateLimit({
    name: "ai",
    windowMs: RATE_WINDOW_MS,
    max: 20,
    message: "Too many AI requests. Please wait a few minutes and try again.",
  })
);
app.use("/api/orders", rateLimit({ name: "orders", windowMs: RATE_WINDOW_MS, max: 60 }));
app.use("/api/payments", rateLimit({ name: "payments", windowMs: RATE_WINDOW_MS, max: 60 }));

// Image uploads arrive as base64 JSON, so this route needs a bigger limit
// than the rest of the API. Registered before the default parser.
app.use("/api/uploads", express.json({ limit: "8mb" }), ensureDatabase, uploadRoutes);

// Parse incoming JSON request bodies.
app.use(express.json());

// Health check - used to confirm the server is alive.
app.get("/", (req, res) => {
  res.json({ ok: true });
});

// Same liveness check on the documented API path (docs #8).
app.get("/api/health", (req, res) => {
  res.status(200).json({ ok: true });
});

// Every route below reads or writes MongoDB. On a serverless cold start no
// connection exists yet, so this guarantees one before any query runs.
app.use("/api", ensureDatabase);

// Feature modules (each module has model/service/controller/routes).
app.use("/api/crops", cropRoutes);
app.use("/api/batches", batchRoutes);
app.use("/api/operator", operatorRoutes);
app.use("/api/admin/crops", adminCropRoutes);
app.use("/api/admin/batches", adminBatchRoutes);
app.use("/api/admin/payments", adminPaymentRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/users", userRoutes);
app.use("/api/user", userStatsRoutes);
app.use("/api/admin", adminUserRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/ai", aiRoutes);

// Unknown route -> clean JSON 404 instead of an HTML error page.
app.use((req, res) => {
  res.status(404).json({ success: false, message: "Route not found" });
});

// Must be registered last so it can catch every error.
app.use(errorHandler);

export default app;