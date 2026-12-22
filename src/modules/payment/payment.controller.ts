import type { NextFunction, Request, Response } from "express";
import type Stripe from "stripe";
import { env } from "../../config/env.js";
import { getStripe } from "../../config/stripe.js";
import { parseEnum, parsePagination } from "../../utils/query.js";
import { PAYMENT_RECORD_STATUSES } from "./payment.model.js";
import {
  confirmPaidOrder,
  createCheckoutSession,
  failPayment,
  getAdminPayments,
  getMyPayments,
  verifySessionForBuyer,
} from "./payment.service.js";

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

    // Optional ?status=VALID|FAILED|CANCELLED filter, validated against the enum.
    const status = parseEnum(req.query.status, PAYMENT_RECORD_STATUSES, "status");
    const { page, limit } = parsePagination(req.query, { limit: 10 });

    const result = await getMyPayments(email, status, page, limit);

    res.status(200).json({ success: true, message: "Payments fetched", data: result });
  } catch (error) {
    next(error);
  }
};

// POST /api/payments/checkout - start Stripe Checkout for one order.
export const createCheckoutHandler = async (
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

    const { orderId } = req.body as { orderId?: unknown };
    if (typeof orderId !== "string" || !orderId) {
      res.status(400).json({ success: false, message: "orderId is required" });
      return;
    }

    const session = await createCheckoutSession(orderId, email);
    if (!session) {
      res.status(404).json({ success: false, message: "Order not found" });
      return;
    }

    // The client redirects the buyer to checkoutUrl.
    res.status(200).json({
      success: true,
      message: "Checkout created",
      data: { checkoutUrl: session.url, sessionId: session.id },
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/payments/verify/:sessionId - called by the success page.
export const verifySessionHandler = async (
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

    // Express 5 types params as string | string[], so we normalize it.
    const sessionId = String(req.params.sessionId);

    const order = await verifySessionForBuyer(sessionId, email);
    if (!order) {
      res.status(404).json({ success: false, message: "Order not found" });
      return;
    }

    res.status(200).json({ success: true, message: "Payment checked", data: order });
  } catch (error) {
    next(error);
  }
};

// POST /api/payments/webhook - Stripe calls this after payment events.
// It is registered in app.ts BEFORE express.json(),
// because the signature check needs the raw request body.
export const stripeWebhookHandler = async (req: Request, res: Response): Promise<void> => {
  const signature = req.headers["stripe-signature"];

  // Without the endpoint secret we cannot prove the request came from Stripe.
  if (!env.STRIPE_WEBHOOK_SECRET) {
    res.status(500).json({ success: false, message: "Stripe webhook secret is not configured" });
    return;
  }

  if (typeof signature !== "string") {
    res.status(400).json({ success: false, message: "Missing Stripe signature" });
    return;
  }

  let event: Stripe.Event;
  try {
    // constructEvent checks the signature. It throws when the body
    // was changed or the request did not come from Stripe.
    event = getStripe().webhooks.constructEvent(req.body, signature, env.STRIPE_WEBHOOK_SECRET);
  } catch {
    res.status(400).json({ success: false, message: "Invalid Stripe signature" });
    return;
  }

  try {
    // A Checkout session can finish as a paid payment or, for delayed
    // methods (bank transfer, ...), succeed later.
    if (
      event.type === "checkout.session.completed" ||
      event.type === "checkout.session.async_payment_succeeded"
    ) {
      const session = event.data.object;

      // payment_status "paid" means the money really was collected.
      // A delayed method is "unpaid" here and gets confirmed by the
      // async_payment_succeeded event above.
      if (session.payment_status === "paid" && session.metadata?.orderId) {
        await confirmPaidOrder(session.metadata.orderId, session);
      }
    } else if (event.type === "checkout.session.expired") {
      // The buyer never finished paying - close the order.
      const session = event.data.object;
      if (session.metadata?.orderId) {
        await failPayment(session.metadata.orderId, "CANCELLED");
      }
    } else if (event.type === "checkout.session.async_payment_failed") {
      // A delayed payment method failed after checkout closed.
      const session = event.data.object;
      if (session.metadata?.orderId) {
        await failPayment(session.metadata.orderId, "FAILED");
      }
    }
    // Other event types are ignored on purpose.

    // Answer 200 quickly so Stripe stops retrying.
    res.status(200).json({ received: true });
  } catch (error) {
    // Log the reason for the developer, then tell Stripe to retry later.
    console.error(
      "Stripe webhook handling failed:",
      error instanceof Error ? error.message : error
    );
    res.status(500).json({ success: false, message: "Webhook handling failed" });
  }
};

// GET /api/admin/payments - admin view of every payment record.
export const getAdminPaymentsHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    // Optional ?status=VALID|FAILED|CANCELLED filter, validated against the enum.
    const status = parseEnum(req.query.status, PAYMENT_RECORD_STATUSES, "status");
    const { page, limit } = parsePagination(req.query, { limit: 10 });

    const result = await getAdminPayments(status, page, limit);

    res.status(200).json({ success: true, message: "Payments fetched", data: result });
  } catch (error) {
    next(error);
  }
};
