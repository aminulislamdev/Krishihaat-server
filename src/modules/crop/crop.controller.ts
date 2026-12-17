import type { NextFunction, Request, Response } from "express";
import { getActiveCrops, getAllCrops } from "./crop.service.js";

// GET /api/crops - public list of active crops.
export const getCropsHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const crops = await getActiveCrops();

    res.status(200).json({ success: true, message: "Crops fetched", data: crops });
  } catch (error) {
    next(error);
  }
};

// GET /api/admin/crops - admin list of all crops (active and inactive).
export const getAllCropsHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const crops = await getAllCrops();

    res.status(200).json({ success: true, message: "Crops fetched", data: crops });
  } catch (error) {
    next(error);
  }
};
