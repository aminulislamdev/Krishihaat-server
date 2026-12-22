import { Router } from "express";
import { verifyAdmin } from "../../middlewares/verifyAdmin.js";
import { verifyOperator } from "../../middlewares/verifyOperator.js";
import { verifyOperatorOrAdmin } from "../../middlewares/verifyOperatorOrAdmin.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import {
  createBatchHandler,
  deleteBatchHandler,
  getAdminBatchesHandler,
  getBatchHandler,
  getBatchOrdersHandler,
  getBatchesHandler,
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

// Owner operator or admin: the buyer list of one batch (with summary).
batchRoutes.get("/:id/orders", verifyToken, verifyOperatorOrAdmin, getBatchOrdersHandler);

// Routes mounted at /api/admin/batches
export const adminBatchRoutes = Router();

// Only admins can see every batch of every operator (read-only).
adminBatchRoutes.get("/", verifyToken, verifyAdmin, getAdminBatchesHandler);
