import type { NextFunction, Request, Response } from "express";
import { getOperatorBatchById, getOperatorBatches } from "../batch/batch.service.js";
import { getOperatorStats } from "./operator.service.js";

// GET /api/operator/batches - the logged-in operator's own batches.
export const getOperatorBatchesHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const email = req.user?.email;
    if (!email) {
      res.status(401).json({ success: false, message: "Unauthorized" });
      return;
    }

    // Optional ?status= filter for the my-batches table.
    const status = typeof req.query.status === "string" ? req.query.status : undefined;

    const batches = await getOperatorBatches(email, status);

    res.status(200).json({ success: true, message: "Batches fetched", data: batches });
  } catch (error) {
    next(error);
  }
};

// GET /api/operator/batches/:id - one own batch (edit form pre-fill).
export const getOperatorBatchHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const email = req.user?.email;
    if (!email) {
      res.status(401).json({ success: false, message: "Unauthorized" });
      return;
    }

    const id = String(req.params.id);

    const batch = await getOperatorBatchById(email, id);
    if (!batch) {
      // Not found and not-yours look identical on purpose.
      res.status(404).json({ success: false, message: "Batch not found" });
      return;
    }

    res.status(200).json({ success: true, message: "Batch fetched", data: batch });
  } catch (error) {
    next(error);
  }
};

// GET /api/operator/stats - numbers for the operator dashboard.
export const getOperatorStatsHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const email = req.user?.email;
    if (!email) {
      res.status(401).json({ success: false, message: "Unauthorized" });
      return;
    }

    const stats = await getOperatorStats(email);

    res.status(200).json({ success: true, message: "Stats fetched", data: stats });
  } catch (error) {
    next(error);
  }
};
