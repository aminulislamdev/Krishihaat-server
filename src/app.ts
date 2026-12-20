/// <reference path="./types/express.d.ts" />
// The reference above is explicit on purpose: the Request.user declaration
// must be part of every build, even one that type-checks from the entry file
// instead of the tsconfig "include" (as Vercel does).

import cors from "cors";
import express from "express";
import { env } from "./config/env.js";
import { ensureDatabase } from "./middlewares/ensureDatabase.js";
import { errorHandler } from "./middlewares/errorHandler.js";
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

// Allow only our Next.js client to call this API.
// CLIENT_URL is normalized in env.ts (no trailing slash), and in production
// it must be the deployed web origin: https://krishihaat-c.vercel.app
// credentials: true lets the browser send cookies when needed.
app.use(cors({ origin: env.CLIENT_URL, credentials: true }));

// Stripe needs the RAW request body to verify the webhook signature,
// so this one route must be registered BEFORE express.json().
// It also touches the database, so the connection guard runs first.
app.post(
  "/api/payments/webhook",
  express.raw({ type: "application/json" }),
  ensureDatabase,
  stripeWebhookHandler
);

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