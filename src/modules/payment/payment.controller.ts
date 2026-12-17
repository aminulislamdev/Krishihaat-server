import type { NextFunction, Request, Response } from "express";
import { getMyPayments } from "./payment.service.js";

// GET /api/payments/my - the logged-in buyer's payment history.
export const getMyPaymentsHandler = async (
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

    // Optional ?status=VALID|FAILED|CANCELLED filter.
    const status = typeof req.query.status === "string" ? req.query.status : undefined;

    const payments = await getMyPayments(email, status);

    res.status(200).json({ success: true, message: "Payments fetched", data: payments });
  } catch (error) {
    next(error);
  }
};
