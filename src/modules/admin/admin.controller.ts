import type { NextFunction, Request, Response } from "express";
import { getAdminStats } from "./admin.service.js";

// GET /api/admin/stats - platform overview numbers + chart data.
export const getAdminStatsHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const stats = await getAdminStats();

    res.status(200).json({ success: true, message: "Stats fetched", data: stats });
  } catch (error) {
    next(error);
  }
};
