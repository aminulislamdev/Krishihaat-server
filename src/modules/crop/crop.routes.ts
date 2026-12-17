import { Router } from "express";
import { verifyAdmin } from "../../middlewares/verifyAdmin.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import {
  createCropHandler,
  deleteCropHandler,
  getAllCropsHandler,
  getCropsHandler,
  updateCropHandler,
} from "./crop.controller.js";

// Routes mounted at /api/crops
export const cropRoutes = Router();

// Public: anyone can browse the active crop list.
cropRoutes.get("/", getCropsHandler);

// Admin: create a crop (mutations live on /api/crops per the API design).
cropRoutes.post("/", verifyToken, verifyAdmin, createCropHandler);

// Admin: edit a crop or activate/deactivate it.
cropRoutes.patch("/:id", verifyToken, verifyAdmin, updateCropHandler);

// Admin: delete a crop - blocked with 409 while a batch uses it (BR-07).
cropRoutes.delete("/:id", verifyToken, verifyAdmin, deleteCropHandler);

// Routes mounted at /api/admin/crops
export const adminCropRoutes = Router();

// Only admins can see every crop, including inactive ones.
adminCropRoutes.get("/", verifyToken, verifyAdmin, getAllCropsHandler);
