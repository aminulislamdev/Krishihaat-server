import type { NextFunction, Request, Response } from "express";
import { CROP_CATEGORIES, isCropCategory } from "./crop.model.js";
import {
  createCrop,
  deleteCrop,
  getActiveCrops,
  getAllCrops,
  updateCrop,
  type CropUpdateInput,
} from "./crop.service.js";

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

// PATCH /api/crops/:id - admin edits a crop (also activate / deactivate).
export const updateCropHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    // Express 5 types params as string | string[], so we normalize it.
    const id = String(req.params.id);
    const body = req.body as Record<string, unknown>;

    // Whitelist: only these fields can ever change.
    const updates: CropUpdateInput = {};

    if (body.name !== undefined) {
      if (typeof body.name !== "string" || !body.name.trim()) {
        res.status(400).json({ success: false, message: "name cannot be empty" });
        return;
      }
      updates.name = body.name.trim();
    }

    if (body.category !== undefined) {
      if (typeof body.category !== "string" || !isCropCategory(body.category)) {
        res.status(400).json({
          success: false,
          message: `category must be one of: ${CROP_CATEGORIES.join(", ")}`,
        });
        return;
      }
      updates.category = body.category;
    }

    if (body.image !== undefined) {
      if (typeof body.image !== "string" || !body.image.trim()) {
        res.status(400).json({ success: false, message: "image cannot be empty" });
        return;
      }
      updates.image = body.image.trim();
    }

    if (body.season !== undefined) {
      if (typeof body.season !== "string" || !body.season.trim()) {
        res.status(400).json({ success: false, message: "season cannot be empty" });
        return;
      }
      updates.season = body.season.trim();
    }

    if (body.description !== undefined) {
      if (typeof body.description !== "string") {
        res.status(400).json({ success: false, message: "description must be text" });
        return;
      }
      updates.description = body.description.trim();
    }

    // Activate / deactivate uses the same endpoint.
    if (body.isActive !== undefined) {
      if (typeof body.isActive !== "boolean") {
        res.status(400).json({ success: false, message: "isActive must be true or false" });
        return;
      }
      updates.isActive = body.isActive;
    }

    if (Object.keys(updates).length === 0) {
      res.status(400).json({ success: false, message: "Nothing to update" });
      return;
    }

    const crop = await updateCrop(id, updates);
    if (!crop) {
      res.status(404).json({ success: false, message: "Crop not found" });
      return;
    }

    res.status(200).json({ success: true, message: "Crop updated", data: crop });
  } catch (error) {
    next(error);
  }
};

// DELETE /api/crops/:id - admin deletes a crop that no batch uses.
export const deleteCropHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const id = String(req.params.id);

    const crop = await deleteCrop(id);
    if (!crop) {
      res.status(404).json({ success: false, message: "Crop not found" });
      return;
    }

    res.status(200).json({ success: true, message: "Crop deleted", data: crop });
  } catch (error) {
    next(error);
  }
};
