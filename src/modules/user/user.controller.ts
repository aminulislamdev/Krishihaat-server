import type { NextFunction, Request, Response } from "express";
import { parseEnum, parsePagination } from "../../utils/query.js";
import { USER_ROLES } from "./user.model.js";
import {
  getAllUsers,
  getMyStats,
  getUserByEmail,
  getUserById,
  setOperatorVerified,
  updateUserByEmail,
} from "./user.service.js";

// The profile fields a user is allowed to change themselves.
// email, role and isVerified are NOT here - they are read-only.
const ALLOWED_PROFILE_FIELDS = ["name", "image", "phone", "district", "address", "farmName"];

// GET /api/users/me - profile of the logged-in user.
export const getMyProfile = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const email = req.user?.email;

    // verifyToken should always set req.user, but we check anyway
    // so TypeScript (and the API) stays safe.
    if (!email) {
      res.status(401).json({ success: false, message: "Unauthorized" });
      return;
    }

    const user = await getUserByEmail(email);
    if (!user) {
      res.status(404).json({ success: false, message: "User not found" });
      return;
    }

    // The service already selected only profile fields.
    res.status(200).json({ success: true, message: "Profile fetched", data: user });
  } catch (error) {
    next(error);
  }
};

// GET /api/admin/users - admin only list of all users.
export const getAllUsersHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    // Only the three known roles are accepted (400 otherwise).
    const role = parseEnum(req.query.role, USER_ROLES, "role");
    const { page, limit } = parsePagination(req.query, { limit: 10 });

    const result = await getAllUsers(role, page, limit);

    res.status(200).json({ success: true, message: "Users fetched", data: result });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/users/me - update your own profile.
export const updateMyProfile = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const email = req.user?.email;
    if (!email) {
      res.status(401).json({ success: false, message: "Unauthorized" });
      return;
    }

    // We load the user first because we need the role:
    // farmName is only allowed for operators.
    const existing = await getUserByEmail(email);
    if (!existing) {
      res.status(404).json({ success: false, message: "User not found" });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const updates: Record<string, string> = {};

    // Copy only allowed fields that were actually sent.
    // Anything else (role, email, isVerified...) is silently ignored,
    // so a user can never upgrade their own account.
    for (const field of ALLOWED_PROFILE_FIELDS) {
      const value = body[field];
      if (value === undefined) continue;

      if (typeof value !== "string") {
        res.status(400).json({ success: false, message: `${field} must be text` });
        return;
      }

      updates[field] = value.trim();
    }

    if (updates.name === "") {
      res.status(400).json({ success: false, message: "Name cannot be empty" });
      return;
    }

    if (updates.farmName !== undefined && existing.role !== "operator") {
      res.status(400).json({ success: false, message: "Farm name is only for operator accounts" });
      return;
    }

    if (Object.keys(updates).length === 0) {
      res.status(400).json({ success: false, message: "Nothing to update" });
      return;
    }

    const updated = await updateUserByEmail(email, updates);

    res.status(200).json({ success: true, message: "Profile updated", data: updated });
  } catch (error) {
    next(error);
  }
};

// PATCH /api/admin/users/:id/verify - verify or unverify an operator.
export const verifyOperatorHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { isVerified } = req.body as { isVerified?: unknown };

    // The body must contain a real boolean, e.g. { "isVerified": true }.
    if (typeof isVerified !== "boolean") {
      res.status(400).json({ success: false, message: "isVerified must be true or false" });
      return;
    }

    // Express 5 types params as string | string[],
    // so we normalize the id to one plain string.
    const id = String(req.params.id);

    const target = await getUserById(id);
    if (!target) {
      res.status(404).json({ success: false, message: "User not found" });
      return;
    }

    // Only farmer groups are verified - a buyer or admin never needs it.
    if (target.role !== "operator") {
      res.status(400).json({ success: false, message: "Only operator accounts can be verified" });
      return;
    }

    const updated = await setOperatorVerified(id, isVerified);

    res.status(200).json({
      success: true,
      message: isVerified ? "Operator verified" : "Operator unverified",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/user/stats - numbers for the buyer dashboard cards.
export const getMyStatsHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const email = req.user?.email;
    if (!email) {
      res.status(401).json({ success: false, message: "Unauthorized" });
      return;
    }

    const stats = await getMyStats(email);

    res.status(200).json({ success: true, message: "Stats fetched", data: stats });
  } catch (error) {
    next(error);
  }
};
