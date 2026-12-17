import { Router } from "express";
import { verifyToken } from "../../middlewares/verifyToken.js";
import { verifyUser } from "../../middlewares/verifyUser.js";
import {
  createCheckoutHandler,
  getMyPaymentsHandler,
  verifySessionHandler,
} from "./payment.controller.js";

// Routes mounted at /api/payments
// (the Stripe webhook is mounted separately in app.ts).
export const paymentRoutes = Router();

// A buyer can only see their own payment history.
paymentRoutes.get("/my", verifyToken, verifyUser, getMyPaymentsHandler);

// Start a Stripe Checkout for one of the buyer's own orders.
paymentRoutes.post("/checkout", verifyToken, verifyUser, createCheckoutHandler);

// The success page calls this to confirm the payment with Stripe.
paymentRoutes.get("/verify/:sessionId", verifyToken, verifyUser, verifySessionHandler);
