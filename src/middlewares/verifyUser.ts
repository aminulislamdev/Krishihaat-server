import type { NextFunction, Request, Response } from "express";
import User from "../modules/user/user.model.js";

// Only buyers (role: "user") can pass this middleware.
export const verifyUser = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const user = await User.findOne({ email: req.user?.email });

    if (!user || user.role !== "user") {
      res.status(403).json({ success: false, message: "Forbidden: user access required" });
      return;
    }

    next();
  } catch (error) {
    // Unexpected database error -> central error handler.
    next(error);
  }
};
