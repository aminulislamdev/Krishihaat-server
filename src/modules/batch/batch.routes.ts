import { Router } from "express";
import { verifyAdmin } from "../../middlewares/verifyAdmin.js";
import { verifyOperator } from "../../middlewares/verifyOperator.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import {
  createBatchHandler,
  deleteBatchHandler,
  getAdminBatchesHandler,
  getBatchHandler,
  getBatchOrdersHandler,
  getBatchesHandler,
  getOperatorBatchHandler,
  getOperatorBatchesHandler,
  getOperatorStatsHandler,
  updateBatchHandler,
  updateBatchStatusHandler,
} from "./batch.controller.js";

// Routes mounted at /api/batches
export const batchRoutes = Router();

// Public: anyone can browse open harvest batches.
// Query: ?search= &category= &district= &sort= &page= &limit=
batchRoutes.get("/", getBatchesHandler);

// Verified operator: create a batch.
// verifyOperator also checks isVerified for write requests.
batchRoutes.post("/", verifyToken, verifyOperator, createBatchHandler);

// Owner: edit an open batch (BR-06 rules live in the service).
batchRoutes.patch("/:id", verifyToken, verifyOperator, updateBatchHandler);

// Owner: dispatch / deliver / cancel - only the transitions in BR-09.
batchRoutes.patch("/:id/status", verifyToken, verifyOperator, updateBatchStatusHandler);

// Owner: delete a batch - 409 while it has confirmed orders (BR-06).
batchRoutes.delete("/:id", verifyToken, verifyOperator, deleteBatchHandler);

// Public: details page of one batch.
batchRoutes.get("/:id", getBatchHandler);

// Owner: the buyer list of one own batch (with summary).
batchRoutes.get("/:id/orders", verifyToken, verifyOperator, getBatchOrdersHandler);

// Routes mounted at /api/operator
export const operatorBatchRoutes = Router();

// An operator only ever sees their own batches (read from the token).
operatorBatchRoutes.get("/batches", verifyToken, verifyOperator, getOperatorBatchesHandler);

// One own batch - used by the edit form.
operatorBatchRoutes.get("/batches/:id", verifyToken, verifyOperator, getOperatorBatchHandler);

// Aggregation numbers for the operator dashboard.
operatorBatchRoutes.get("/stats", verifyToken, verifyOperator, getOperatorStatsHandler);

// Routes mounted at /api/admin/batches
export const adminBatchRoutes = Router();

// Only admins can see every batch of every operator (read-only).
adminBatchRoutes.get("/", verifyToken, verifyAdmin, getAdminBatchesHandler);
