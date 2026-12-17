import type { NextFunction, Request, Response } from "express";
import User from "../modules/user/user.model.js";

// Only admins can pass this middleware.
export const verifyAdmin = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const user = await User.findOne({ email: req.user?.email });

    if (!user || user.role !== "admin") {
      res.status(403).json({ success: false, message: "Forbidden: admin access required" });
      return;
    }

    next();
  } catch (error) {
    next(error);
  }
};
