import { Router } from "express";
import { verifyAdmin } from "../../middlewares/verifyAdmin.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import { getAdminStatsHandler } from "./admin.controller.js";

// Routes mounted at /api/admin
export const adminRoutes = Router();

// Only admins see the platform overview.
adminRoutes.get("/stats", verifyToken, verifyAdmin, getAdminStatsHandler);
