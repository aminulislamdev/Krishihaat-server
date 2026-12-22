import mongoose from "mongoose";
import type Stripe from "stripe";
import { env } from "../../config/env.js";
import { getStripe } from "../../config/stripe.js";
import { httpError } from "../../utils/httpError.js";
import { paginationMeta } from "../../utils/query.js";
import { isMissingCheckoutSession, isTransactionUnsupported } from "../../utils/stripeError.js";
import {
  consumeStockForOrder,
  hasStockBeenTaken,
  releaseStockForOrder,
  reserveStockForOrder,
} from "../batch/batch.service.js";
import {
  getOrderById,
  markOrderFailed,
  markOrderPaid,
  markOrderRefundPending,
  setOrderCheckoutSession,
  setOrderInventoryStatus,
} from "../order/order.service.js";
import Payment from "./payment.model.js";

// Get one page of the buyer's payment history, newest first.
// The email comes from the token, so it is always their own history.
export const getMyPayments = async (
  buyerEmail: string,
  status?: string,
  page = 1,
  limit = 10
) => {
  const filter: Record<string, unknown> = { buyerEmail };

  if (status) {
    filter.status = status;
  }

  const [payments, total] = await Promise.all([
    Payment.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Payment.countDocuments(filter),
  ]);

  return { payments, ...paginationMeta(total, page, limit) };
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

  // Reuse the Checkout page of the previous attempt while it is still open,
  // so double clicks or a retry never create two active sessions.
  if (order.checkoutSessionId) {
    let existing: Stripe.Checkout.Session | null = null;
    try {
      existing = await getStripe().checkout.sessions.retrieve(order.checkoutSessionId);
    } catch {
      // Unknown/deleted session: fall through and create a fresh one.
    }

    if (existing?.status === "open" && existing.url) return existing;

    // The session finished but the order is still pending: the webhook has
    // not confirmed it yet. Opening a new Checkout would let the buyer pay
    // twice, so ask them to wait instead.
    if (existing?.status === "complete") {
      throw httpError(
        409,
        "A payment for this order is already being confirmed. Check your orders in a moment."
      );
    }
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

  // Remember the session for the retry path. A failed save must not block a
  // payment that Stripe already created - the next retry just opens a new one.
  try {
    await setOrderCheckoutSession(String(order._id), session.id);
  } catch (error) {
    console.error(
      "Could not store the Checkout session id:",
      error instanceof Error ? error.message : error
    );
  }

  return session;
};

// Load a Checkout Session straight from Stripe.
// We never trust a session id alone - Stripe must confirm it.
export const retrieveCheckoutSession = async (sessionId: string) => {
  return getStripe().checkout.sessions.retrieve(sessionId);
};

// One order as the payment module receives it from the order service.
type OrderDoc = NonNullable<Awaited<ReturnType<typeof getOrderById>>>;

// Write the VALID payment record once per order.
// The unique (orderId, status) index is the final guard when the webhook
// and the success page run at the same time.
const ensureValidPaymentRecord = async (
  order: OrderDoc,
  checkoutSession: Stripe.Checkout.Session,
  session?: mongoose.ClientSession
) => {
  const existing = await Payment.findOne({ orderId: order._id, status: "VALID" }).session(
    session ?? null
  );
  if (existing) return existing;

  const record = {
    orderId: order._id,
    batchId: order.batchId,
    tranId: order.tranId,
    paymentIntentId:
      typeof checkoutSession.payment_intent === "string"
        ? checkoutSession.payment_intent
        : checkoutSession.payment_intent?.id,
    amount: order.totalAmount,
    currency: (checkoutSession.currency ?? env.STRIPE_CURRENCY).toUpperCase(),
    status: "VALID" as const,
    cardType: checkoutSession.payment_method_types?.[0],
    buyerEmail: order.buyerEmail,
    operatorEmail: order.operatorEmail,
    cropName: order.cropName,
  };

  try {
    const [created] = await Payment.create([record], session ? { session } : undefined);
    return created;
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      // Another callback wrote it first. The retry reads it and finishes
      // the remaining steps instead of starting over.
      return Payment.findOne({ orderId: order._id, status: "VALID" }).session(session ?? null);
    }
    throw error;
  }
};

// One resumable pass over an order Stripe says is paid.
// Every step is idempotent, so a crash anywhere is repaired by the next
// webhook retry or success-page call instead of being skipped forever.
const finalizePaidOrder = async (
  orderId: string,
  checkoutSession: Stripe.Checkout.Session,
  session?: mongoose.ClientSession
) => {
  const existing = await getOrderById(orderId, session);
  if (!existing) return null;

  // The amount Stripe actually charged must match our own stored total.
  if (checkoutSession.amount_total !== Math.round((existing.totalAmount ?? 0) * 100)) {
    throw new Error("Payment amount does not match the order total");
  }

  // A refunding order stays refunding: never turn it back into a sale.
  if (existing.paymentStatus === "refund_pending") {
    await ensureValidPaymentRecord(existing, checkoutSession, session);
    return existing;
  }

  const paidNow = await markOrderPaid(orderId, session);
  const order = paidNow ?? (await getOrderById(orderId, session));
  if (!order) return null;

  await ensureValidPaymentRecord(order, checkoutSession, session);

  // 1) Normal case: the order already holds a reservation. Consume it
  //    WITHOUT touching availableKg - the kg left the pool at order time.
  if (await consumeStockForOrder(order.batchId, order._id, session)) {
    await setOrderInventoryStatus(String(order._id), "consumed", session);
    return order;
  }

  // 2) Legacy order whose kg was deducted after payment (before the
  //    reservation model). Nothing to deduct again.
  if (await hasStockBeenTaken(order.batchId, order._id, session)) {
    await setOrderInventoryStatus(String(order._id), "consumed", session);
    return order;
  }

  // 3) No reservation survived (crash, legacy pending order): reserve now.
  if (await reserveStockForOrder(order.batchId, order._id, order.quantityKg ?? 0, session)) {
    await consumeStockForOrder(order.batchId, order._id, session);
    await setOrderInventoryStatus(String(order._id), "consumed", session);
    return order;
  }

  // 4) The kg is gone. The payment is real, so the VALID record stays
  //    and the order is marked for a refund instead.
  return markOrderRefundPending(orderId, session);
};

// Confirm an order after Stripe says it was paid.
// Safe to call any number of times: the webhook AND the success page do.
// A transaction makes the three writes all-or-nothing where the deployment
// supports it (MongoDB Atlas); on a standalone server the same idempotent
// steps run without one and a retry repairs any partial state.
export const confirmPaidOrder = async (
  orderId: string,
  checkoutSession: Stripe.Checkout.Session
) => {
  if (!mongoose.isValidObjectId(orderId)) return null;

  const dbSession = await mongoose.startSession();
  try {
    try {
      return await dbSession.withTransaction(() =>
        finalizePaidOrder(orderId, checkoutSession, dbSession)
      );
    } catch (error) {
      if (!isTransactionUnsupported(error)) throw error;

      console.warn(
        "[payment] MongoDB transactions are unavailable - using the idempotent fallback"
      );
      return await finalizePaidOrder(orderId, checkoutSession);
    }
  } finally {
    await dbSession.endSession();
  }
};

// Record a failed or cancelled payment attempt (retry-safe as well).
export const failPayment = async (orderId: string, status: "FAILED" | "CANCELLED") => {
  // The id comes from webhook metadata, outside our control. A malformed
  // value must not throw a cast error (Stripe would retry forever).
  if (!mongoose.isValidObjectId(orderId)) return;

  // Conditional update: a duplicate event, or one for an already paid
  // order, changes nothing.
  const failedNow = await markOrderFailed(orderId);
  const order = failedNow ?? (await getOrderById(orderId));
  if (!order) return;

  // Never write a failure record over a real payment.
  if (order.paymentStatus === "paid") return;
  if (order.status !== "failed") return;

  // The buyer never paid: give the reserved kg back. Idempotent, and it
  // can never release a consumed (paid) reservation.
  await releaseStockForOrder(order.batchId, order._id, order.quantityKg ?? 0);
  await setOrderInventoryStatus(String(order._id), "released");

  const record = {
    orderId: order._id,
    batchId: order.batchId,
    tranId: order.tranId,
    amount: order.totalAmount,
    currency: env.STRIPE_CURRENCY.toUpperCase(),
    status,
    buyerEmail: order.buyerEmail,
    operatorEmail: order.operatorEmail,
    cropName: order.cropName,
  };

  try {
    // Upsert keeps a retry after a partial failure idempotent.
    await Payment.updateOne(
      { orderId: order._id, status },
      { $setOnInsert: record },
      { upsert: true }
    );
  } catch (error) {
    // A concurrent callback already wrote the record - that is fine.
    if ((error as { code?: number }).code !== 11000) throw error;
  }
};

// Confirm the payment shown on the success page.
// The session id from the URL is not trusted - we ask Stripe about it.
export const verifySessionForBuyer = async (sessionId: string, buyerEmail: string) => {
  let session: Stripe.Checkout.Session;

  try {
    session = await retrieveCheckoutSession(sessionId);
  } catch (error) {
    // Unknown session -> null -> the controller answers 404 "Order not found".
    // Anything else (network, auth, Stripe outage) keeps propagating as 5xx.
    if (isMissingCheckoutSession(error)) return null;
    throw error;
  }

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

// Admin overview: one page of payment records (optionally by status)
// plus the total revenue of ALL valid payments.
// The revenue is intentionally independent of the status filter and the page,
// so the number above the table stays the same while filtering.
export const getAdminPayments = async (status?: string, page = 1, limit = 10) => {
  const filter: Record<string, unknown> = {};

  if (status) {
    filter.status = status;
  }

  const [payments, total, totalValidRevenue] = await Promise.all([
    Payment.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Payment.countDocuments(filter),
    getTotalValidRevenue(),
  ]);

  return { payments, ...paginationMeta(total, page, limit), totalValidRevenue };
};
