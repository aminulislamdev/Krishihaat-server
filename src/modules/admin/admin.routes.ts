import { Router } from "express";
import { verifyAdmin } from "../../middlewares/verifyAdmin.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import {
  getAdminOrderHandler,
  getAdminOrdersHandler,
  getAdminStatsHandler,
} from "./admin.controller.js";

// Routes mounted at /api/admin
export const adminRoutes = Router();

// Only admins see the platform overview.
adminRoutes.get("/stats", verifyToken, verifyAdmin, getAdminStatsHandler);

// Admin order oversight: every order, then one by id. Read-only.
adminRoutes.get("/orders", verifyToken, verifyAdmin, getAdminOrdersHandler);
adminRoutes.get("/orders/:id", verifyToken, verifyAdmin, getAdminOrderHandler);
