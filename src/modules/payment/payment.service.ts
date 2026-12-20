import mongoose from "mongoose";
import type Stripe from "stripe";
import { env } from "../../config/env.js";
import { getStripe } from "../../config/stripe.js";
import { httpError } from "../../utils/httpError.js";
import { reduceAvailableKg } from "../batch/batch.service.js";
import {
  getOrderById,
  markOrderFailed,
  markOrderPaid,
  markOrderRefundPending,
} from "../order/order.service.js";
import Payment from "./payment.model.js";

// Get the payment history of one buyer, newest first.
// The email comes from the token, so it is always their own history.
export const getMyPayments = async (buyerEmail: string, status?: string) => {
  const filter: Record<string, unknown> = { buyerEmail };

  if (status) {
    filter.status = status;
  }

  return Payment.find(filter).sort({ createdAt: -1 });
};

// Create a Stripe Checkout page for one pending order.
// The buyer is redirected to the URL Stripe returns.
export const createCheckoutSession = async (orderId: string, buyerEmail: string) => {
  const order = await getOrderById(orderId);

  // Ownership + state checks: only the buyer's own unpaid order.
  if (!order || order.buyerEmail !== buyerEmail) return null;

  if (order.status !== "pending" || order.paymentStatus !== "unpaid") {
    // A real client error, not a server crash: the order is already handled.
    throw httpError(400, "This order is not waiting for payment");
  }

  // Every order total in KrishiHaat is in BDT. Charging it in another
  // currency would turn ৳1,000 into $1,000, so refuse instead of guessing.
  if (env.STRIPE_CURRENCY !== "bdt") {
    throw httpError(500, "STRIPE_CURRENCY must be bdt because order totals are in BDT");
  }

  const session = await getStripe().checkout.sessions.create({
    mode: "payment",
    customer_email: order.buyerEmail,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: env.STRIPE_CURRENCY,
          // BDT has two decimals (paisa), so Stripe wants the amount
          // multiplied by 100: ৳1,000 -> 100000.
          unit_amount: Math.round(order.totalAmount * 100),
          product_data: {
            name: order.batchTitle,
            description: `${order.quantityKg} kg from ${order.farmName}`,
          },
        },
      },
    ],
    // Metadata travels with the session, so the webhook
    // and the success page can find this order again.
    metadata: { orderId: String(order._id), tranId: order.tranId },
    success_url: `${env.CLIENT_URL}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${env.CLIENT_URL}/payment/cancel?order_id=${order._id}`,
  });

  return session;
};

// Load a Checkout Session straight from Stripe.
// We never trust a session id alone - Stripe must confirm it.
export const retrieveCheckoutSession = async (sessionId: string) => {
  return getStripe().checkout.sessions.retrieve(sessionId);
};

// Confirm an order after Stripe says it was paid.
// Safe to call twice: the webhook AND the success page both call it.
export const confirmPaidOrder = async (orderId: string, session: Stripe.Checkout.Session) => {
  const order = await getOrderById(orderId);
  if (!order) return null;

  // Already confirmed by a previous callback -> nothing to do.
  if (order.paymentStatus === "paid") return order;

  // The amount Stripe actually charged must match our own stored total.
  if (session.amount_total !== Math.round(order.totalAmount * 100)) {
    throw new Error("Payment amount does not match the order total");
  }

  // Conditional update: if two callbacks arrive together, only one wins.
  const paidOrder = await markOrderPaid(orderId);
  if (!paidOrder) return order;

  // Save the VALID payment record exactly once.
  await Payment.create({
    orderId: paidOrder._id,
    batchId: paidOrder.batchId,
    tranId: paidOrder.tranId,
    paymentIntentId:
      typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id,
    amount: paidOrder.totalAmount,
    currency: (session.currency ?? env.STRIPE_CURRENCY).toUpperCase(),
    status: "VALID",
    cardType: session.payment_method_types?.[0],
    buyerEmail: paidOrder.buyerEmail,
    operatorEmail: paidOrder.operatorEmail,
    cropName: paidOrder.cropName,
  });

  // Challenge 4 - no overselling: ONE atomic conditional update.
  // It returns null when another buyer already took the last kg.
  const updatedBatch = await reduceAvailableKg(String(paidOrder.batchId), paidOrder.quantityKg ?? 0);

  if (!updatedBatch) {
    // The kg is gone. The payment is real, so the VALID record stays
    // and the order is marked for a refund instead.
    return markOrderRefundPending(String(paidOrder._id));
  }

  return paidOrder;
};

// Record a failed or cancelled payment attempt.
export const failPayment = async (orderId: string, status: "FAILED" | "CANCELLED") => {
  // The id comes from webhook metadata, outside our control. A malformed
  // value must not throw a cast error (Stripe would retry forever).
  if (!mongoose.isValidObjectId(orderId)) return;

  // The conditional update makes this idempotent: a duplicate event,
  // or one for an already paid order, changes nothing and writes no record.
  const failedOrder = await markOrderFailed(orderId);
  if (!failedOrder) return;

  await Payment.create({
    orderId: failedOrder._id,
    batchId: failedOrder.batchId,
    tranId: failedOrder.tranId,
    amount: failedOrder.totalAmount,
    currency: env.STRIPE_CURRENCY.toUpperCase(),
    status,
    buyerEmail: failedOrder.buyerEmail,
    operatorEmail: failedOrder.operatorEmail,
    cropName: failedOrder.cropName,
  });
};

// Confirm the payment shown on the success page.
// The session id from the URL is not trusted - we ask Stripe about it.
export const verifySessionForBuyer = async (sessionId: string, buyerEmail: string) => {
  const session = await retrieveCheckoutSession(sessionId);

  const orderId = session.metadata?.orderId;
  if (!orderId) return null;

  const order = await getOrderById(orderId);
  // Only the buyer who owns the order may confirm it.
  if (!order || order.buyerEmail !== buyerEmail) return null;

  // Stripe says it is paid -> confirm (same safe function as the webhook).
  if (session.payment_status === "paid") {
    await confirmPaidOrder(orderId, session);
  }

  // Return the fresh state.
  return getOrderById(orderId);
};

// Total money this operator has received (VALID payments only).
// Used by the operator dashboard aggregation stats.
export const getOperatorRevenue = async (operatorEmail: string) => {
  const [result] = await Payment.aggregate([
    { $match: { operatorEmail, status: "VALID" } },
    { $group: { _id: null, total: { $sum: "$amount" } } },
  ]);

  return result?.total ?? 0;
};

// Sum of every VALID payment - the platform's total revenue.
export const getTotalValidRevenue = async () => {
  const [result] = await Payment.aggregate([
    { $match: { status: "VALID" } },
    { $group: { _id: null, total: { $sum: "$amount" } } },
  ]);

  return result?.total ?? 0;
};

// Admin overview: every payment record (optionally by status)
// plus the total revenue of ALL valid payments.
// The revenue is intentionally independent of the status filter,
// so the number above the table stays the same while filtering.
export const getAdminPayments = async (status?: string) => {
  const filter: Record<string, unknown> = {};

  if (status) {
    filter.status = status;
  }

  const [payments, totalValidRevenue] = await Promise.all([
    Payment.find(filter).sort({ createdAt: -1 }),
    getTotalValidRevenue(),
  ]);

  return { payments, totalValidRevenue };
};
