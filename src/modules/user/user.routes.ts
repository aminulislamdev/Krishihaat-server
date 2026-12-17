import { Router } from "express";
import { verifyAdmin } from "../../middlewares/verifyAdmin.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import { verifyUser } from "../../middlewares/verifyUser.js";
import {
  getAllUsersHandler,
  getMyProfile,
  getMyStatsHandler,
  updateMyProfile,
  verifyOperatorHandler,
} from "./user.controller.js";

// Routes mounted at /api/users
export const userRoutes = Router();

// Any logged-in user can read their own profile.
userRoutes.get("/me", verifyToken, getMyProfile);

// Any logged-in user can update their own profile
// (email and role are ignored by the controller).
userRoutes.patch("/me", verifyToken, updateMyProfile);

// Routes mounted at /api/user (singular) - the documented stats endpoint.
export const userStatsRoutes = Router();

// Buyers see their own dashboard numbers.
userStatsRoutes.get("/stats", verifyToken, verifyUser, getMyStatsHandler);

// Routes mounted at /api/admin (the user-management part)
export const adminUserRoutes = Router();

// Only admins can list every user (?role=operator filters by role).
adminUserRoutes.get("/users", verifyToken, verifyAdmin, getAllUsersHandler);

// Only admins can verify or unverify an operator.
adminUserRoutes.patch("/users/:id/verify", verifyToken, verifyAdmin, verifyOperatorHandler);
