import type { NextFunction, Request, Response } from "express";
import { CROP_CATEGORIES, isCropCategory } from "./crop.model.js";
import { createCrop, getActiveCrops, getAllCrops } from "./crop.service.js";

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

// POST /api/crops - admin creates a new crop.
export const createCropHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const body = req.body as Record<string, unknown>;

    // Read text fields safely: only accept plain strings and trim them.
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const category = typeof body.category === "string" ? body.category : "";
    const image = typeof body.image === "string" ? body.image.trim() : "";
    const season = typeof body.season === "string" ? body.season.trim() : "";
    const description = typeof body.description === "string" ? body.description.trim() : undefined;

    if (!name || !image || !season) {
      res.status(400).json({ success: false, message: "name, image and season are required" });
      return;
    }

    // The category must be one of the six known values.
    // The type guard also narrows "category" to the enum type for TypeScript.
    if (!isCropCategory(category)) {
      res.status(400).json({
        success: false,
        message: `category must be one of: ${CROP_CATEGORIES.join(", ")}`,
      });
      return;
    }

    // isActive is NOT read from the body: a new crop starts active.
    const crop = await createCrop({ name, category, image, season, description });

    res.status(201).json({ success: true, message: "Crop created", data: crop });
  } catch (error) {
    next(error);
  }
};
