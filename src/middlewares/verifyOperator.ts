import type { NextFunction, Request, Response } from "express";
import User from "../modules/user/user.model.js";

// Only operators can pass. Creating or changing a batch also
// requires that the admin has verified the operator.
export const verifyOperator = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const user = await User.findOne({ email: req.user?.email });

    if (!user || user.role !== "operator") {
      res.status(403).json({ success: false, message: "Forbidden: operator access required" });
      return;
    }

    // GET requests only read data, so an unverified operator may use them.
    // POST / PATCH / PUT / DELETE change data and need verification.
    const isWriteAction = ["POST", "PATCH", "PUT", "DELETE"].includes(req.method);
    if (isWriteAction && !user.isVerified) {
      res.status(403).json({ success: false, message: "Your operator account is not verified yet" });
      return;
    }

    next();
  } catch (error) {
    next(error);
  }
};
