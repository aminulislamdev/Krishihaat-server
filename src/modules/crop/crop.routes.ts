import { Router } from "express";
import { verifyAdmin } from "../../middlewares/verifyAdmin.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import { getAllCropsHandler, getCropsHandler } from "./crop.controller.js";

// Routes mounted at /api/crops
export const cropRoutes = Router();

// Public: anyone can browse the active crop list.
cropRoutes.get("/", getCropsHandler);

// Routes mounted at /api/admin/crops
export const adminCropRoutes = Router();

// Only admins can see every crop, including inactive ones.
adminCropRoutes.get("/", verifyToken, verifyAdmin, getAllCropsHandler);
