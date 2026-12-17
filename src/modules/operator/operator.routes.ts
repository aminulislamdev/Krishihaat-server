import { Router } from "express";
import { verifyOperator } from "../../middlewares/verifyOperator.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import {
  getOperatorBatchHandler,
  getOperatorBatchesHandler,
  getOperatorStatsHandler,
} from "./operator.controller.js";

// Routes mounted at /api/operator
export const operatorRoutes = Router();

// An operator only ever sees their own batches (read from the token).
operatorRoutes.get("/batches", verifyToken, verifyOperator, getOperatorBatchesHandler);

// One own batch - used by the edit form.
operatorRoutes.get("/batches/:id", verifyToken, verifyOperator, getOperatorBatchHandler);

// Aggregation numbers for the operator dashboard.
operatorRoutes.get("/stats", verifyToken, verifyOperator, getOperatorStatsHandler);
