import type { NextFunction, Request, Response } from "express";
import {
  createBatch,
  deleteBatch,
  getAdminBatches,
  getBatchById,
  getBatchOrdersForOperator,
  getBatches,
  getOperatorBatchById,
  getOperatorBatches,
  getOperatorStats,
  updateBatch,
  updateBatchStatus,
  type BatchUpdateInput,
} from "./batch.service.js";

// GET /api/batches - public list of open batches.
// Search, filter, sort and paging all happen on the server
// (Challenges 1 and 3), never with .filter() on the client.
export const getBatchesHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    // req.query values can be string or string[],
    // so we only use them when they are plain strings.
    const text = (value: unknown) => (typeof value === "string" ? value : undefined);

    // page starts at 1, limit defaults to 9 and is capped at 50
    // so one request can never load the whole collection.
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Number(req.query.limit) || 9);

    const result = await getBatches({
      search: text(req.query.search),
      category: text(req.query.category),
      district: text(req.query.district),
      sort: text(req.query.sort),
      page,
      limit,
    });

    res.status(200).json({ success: true, message: "Batches fetched", data: result });
  } catch (error) {
    next(error);
  }
};

// GET /api/batches/:id - public details of one batch.
export const getBatchHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    // Express 5 types params as string | string[], so we normalize it.
    const id = String(req.params.id);

    const batch = await getBatchById(id);
    if (!batch) {
      // Same 404 for "invalid id" and "not found" - no internal details leak.
      res.status(404).json({ success: false, message: "Batch not found" });
      return;
    }

    res.status(200).json({ success: true, message: "Batch fetched", data: batch });
  } catch (error) {
    next(error);
  }
};

// POST /api/batches - a verified operator creates a harvest batch.
export const createBatchHandler = async (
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

    const body = req.body as Record<string, unknown>;

    // Read text fields safely: only accept plain strings and trim them.
    const cropId = typeof body.cropId === "string" ? body.cropId : "";
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const description = typeof body.description === "string" ? body.description.trim() : "";
    const image = typeof body.image === "string" ? body.image.trim() : "";
    const district = typeof body.district === "string" ? body.district.trim() : "";

    if (!cropId || !title || !description || !image || !district) {
      res.status(400).json({
        success: false,
        message: "cropId, title, description, image and district are required",
      });
      return;
    }

    // The harvest date must be a real date in the future.
    const harvestDate = new Date(typeof body.harvestDate === "string" ? body.harvestDate : "");
    if (Number.isNaN(harvestDate.getTime()) || harvestDate.getTime() <= Date.now()) {
      res.status(400).json({ success: false, message: "harvestDate must be a future date" });
      return;
    }

    // Every kg / money value must be a positive number.
    const totalKg = Number(body.totalKg);
    const pricePerKg = Number(body.pricePerKg);
    const minOrderKg = Number(body.minOrderKg);
    const deliveryCharge = Number(body.deliveryCharge);
    const numbers = [totalKg, pricePerKg, minOrderKg, deliveryCharge];

    if (!numbers.every((value) => Number.isFinite(value) && value > 0)) {
      res.status(400).json({
        success: false,
        message: "totalKg, pricePerKg, minOrderKg and deliveryCharge must be positive numbers",
      });
      return;
    }

    // availableKg, status and the operator fields are set by the
    // service from the crop and the token - never from the body.
    const batch = await createBatch(
      { cropId, title, description, image, district, harvestDate, totalKg, pricePerKg, minOrderKg, deliveryCharge },
      email
    );

    res.status(201).json({ success: true, message: "Batch created", data: batch });
  } catch (error) {
    next(error);
  }
};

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

// PATCH /api/batches/:id - the owner edits an open batch.
export const updateBatchHandler = async (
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
    const body = req.body as Record<string, unknown>;

    // Whitelist: only these fields can ever change.
    // cropId, status, availableKg and the operator fields are ignored.
    const updates: BatchUpdateInput = {};

    const textFields = ["title", "description", "image", "district"] as const;
    for (const field of textFields) {
      const value = body[field];
      if (value === undefined) continue;

      if (typeof value !== "string" || !value.trim()) {
        res.status(400).json({ success: false, message: `${field} cannot be empty` });
        return;
      }
      updates[field] = value.trim();
    }

    if (body.harvestDate !== undefined) {
      const harvestDate = new Date(typeof body.harvestDate === "string" ? body.harvestDate : "");
      if (Number.isNaN(harvestDate.getTime()) || harvestDate.getTime() <= Date.now()) {
        res.status(400).json({ success: false, message: "harvestDate must be a future date" });
        return;
      }
      updates.harvestDate = harvestDate;
    }

    const numberFields = ["totalKg", "pricePerKg", "minOrderKg", "deliveryCharge"] as const;
    for (const field of numberFields) {
      const value = body[field];
      if (value === undefined) continue;

      const number = Number(value);
      if (!Number.isFinite(number) || number <= 0) {
        res.status(400).json({ success: false, message: `${field} must be a positive number` });
        return;
      }
      updates[field] = number;
    }

    if (Object.keys(updates).length === 0) {
      res.status(400).json({ success: false, message: "Nothing to update" });
      return;
    }

    const batch = await updateBatch(email, id, updates);
    if (!batch) {
      res.status(404).json({ success: false, message: "Batch not found" });
      return;
    }

    res.status(200).json({ success: true, message: "Batch updated", data: batch });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/batches/:id - the owner deletes a batch without confirmed orders.
export const deleteBatchHandler = async (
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

    const batch = await deleteBatch(email, id);
    if (!batch) {
      res.status(404).json({ success: false, message: "Batch not found" });
      return;
    }

    res.status(200).json({ success: true, message: "Batch deleted", data: batch });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/batches/:id/status - dispatch, deliver or cancel an own batch.
export const updateBatchStatusHandler = async (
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

    // Only these three target statuses are valid input.
    // "open" can never be set again (BR-09).
    const { status } = req.body as { status?: unknown };
    const validTargets = ["dispatched", "delivered", "cancelled"];
    if (typeof status !== "string" || !validTargets.includes(status)) {
      res.status(400).json({
        success: false,
        message: "status must be dispatched, delivered or cancelled",
      });
      return;
    }

    const batch = await updateBatchStatus(email, id, status);
    if (!batch) {
      res.status(404).json({ success: false, message: "Batch not found" });
      return;
    }

    res.status(200).json({ success: true, message: `Batch marked ${status}`, data: batch });
  } catch (error) {
    next(error);
  }
};

// GET /api/batches/:id/orders - buyer list + summary for one own batch.
export const getBatchOrdersHandler = async (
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

    const result = await getBatchOrdersForOperator(email, id);
    if (!result) {
      res.status(404).json({ success: false, message: "Batch not found" });
      return;
    }

    res.status(200).json({ success: true, message: "Batch orders fetched", data: result });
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

// GET /api/admin/batches - admin read-only list of all batches.
export const getAdminBatchesHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    // Optional ?status= filter.
    const status = typeof req.query.status === "string" ? req.query.status : undefined;

    const batches = await getAdminBatches(status);

    res.status(200).json({ success: true, message: "Batches fetched", data: batches });
  } catch (error) {
    next(error);
  }
};
