import { Router } from "express";
import { getCropsHandler } from "./crop.controller.js";

// Routes mounted at /api/crops
export const cropRoutes = Router();

// Public: anyone can browse the active crop list.
cropRoutes.get("/", getCropsHandler);
