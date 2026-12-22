import type { NextFunction, Request, Response } from "express";
import User from "../modules/user/user.model.js";

// Allows an operator OR an admin through.
// Used by the batch order list: an operator only sees their own batch,
// an admin may inspect any batch. The handler applies that ownership rule.
export const verifyOperatorOrAdmin = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const user = await User.findOne({ email: req.user?.email });

    if (!user || (user.role !== "operator" && user.role !== "admin")) {
      res.status(403).json({
        success: false,
        message: "Forbidden: operator or admin access required",
      });
      return;
    }

    // The handler needs the role to decide between owner-only and any batch.
    if (req.user) req.user.role = user.role;

    next();
  } catch (error) {
    next(error);
  }
};
