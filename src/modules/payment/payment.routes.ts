import { Router } from "express";
import { verifyToken } from "../../middlewares/verifyToken.js";
import { verifyUser } from "../../middlewares/verifyUser.js";
import { getMyPaymentsHandler } from "./payment.controller.js";

// Routes mounted at /api/payments
export const paymentRoutes = Router();

// A buyer can only see their own payment history.
paymentRoutes.get("/my", verifyToken, verifyUser, getMyPaymentsHandler);
