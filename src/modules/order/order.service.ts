import mongoose, { type ClientSession } from "mongoose";
import { isHarvestExpired } from "../../utils/harvestDate.js";
import { httpError } from "../../utils/httpError.js";
import { paginationMeta } from "../../utils/query.js";
import { generateTranId } from "../../utils/tranId.js";
import { getBatchById, releaseStockForOrder, reserveStockForOrder } from "../batch/batch.service.js";
import { getUserByEmail } from "../user/user.service.js";
import Order from "./order.model.js";

// Get one page of the buyer's orders, newest first.
// The email always comes from the token (req.user.email),
// so a buyer can never see someone else's orders.
export const getMyOrders = async (
  buyerEmail: string,
  status?: string,
  page = 1,
  limit = 10
) => {
  const filter: Record<string, unknown> = { buyerEmail };

  if (status) {
    filter.status = status;
  }

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Order.countDocuments(filter),
  ]);

  return { orders, ...paginationMeta(total, page, limit) };
};

// Get one order by id - but only if it belongs to this buyer.
export const getMyOrderById = async (buyerEmail: string, orderId: string) => {
  // A malformed id would make Mongoose throw, so we return null instead.
  if (!mongoose.isValidObjectId(orderId)) return null;

  // buyerEmail in the filter IS the ownership check.
  return Order.findOne({ _id: orderId, buyerEmail });
};

// Dashboard numbers, calculated by MongoDB (aggregation).
export const getBuyerStats = async (buyerEmail: string) => {
  const [stats] = await Order.aggregate([
    // 1. Only this buyer's orders.
    { $match: { buyerEmail } },
    // 2. Group everything into one row of numbers.
    {
      $group: {
        _id: null,
        totalOrders: { $sum: 1 },
        // Active = confirmed or dispatched.
        activeOrders: {
          $sum: { $cond: [{ $in: ["$status", ["confirmed", "dispatched"]] }, 1, 0] },
        },
        // Kg and money only count orders that were actually paid.
        totalKg: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$quantityKg", 0] } },
        totalSpent: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$totalAmount", 0] } },
      },
    },
  ]);

  // No orders yet -> return zeros so the dashboard still renders.
  return {
    totalOrders: stats?.totalOrders ?? 0,
    activeOrders: stats?.activeOrders ?? 0,
    totalKg: stats?.totalKg ?? 0,
    totalSpent: stats?.totalSpent ?? 0,
  };
};

// Find one order by id without an ownership filter.
// Used by the payment callbacks, which have no logged-in user.
// The optional session lets the payment module join a transaction.
export const getOrderById = async (orderId: string, session?: ClientSession) => {
  if (!mongoose.isValidObjectId(orderId)) return null;

  return Order.findById(orderId).session(session ?? null);
};

// Move an order to confirmed/paid.
// The paymentStatus condition makes this safe to call twice:
// only the first call changes the document, the second returns null.
// refund_pending is excluded too: a refunded sale must never turn back
// into a confirmed order (a retried webhook would re-decrement stock).
export const markOrderPaid = async (orderId: string, session?: ClientSession) => {
  return Order.findOneAndUpdate(
    { _id: orderId, paymentStatus: { $nin: ["paid", "refund_pending"] } },
    { $set: { status: "confirmed", paymentStatus: "paid" } },
    { returnDocument: "after", session }
  );
};

// Remember which Stripe Checkout session belongs to the order, so a later
// retry can reuse it while it is still open instead of opening a second one.
export const setOrderCheckoutSession = async (orderId: string, checkoutSessionId: string) => {
  return Order.findByIdAndUpdate(
    orderId,
    { $set: { checkoutSessionId } },
    { returnDocument: "after" }
  );
};

// Move a pending order to failed (payment failed or checkout expired).
export const markOrderFailed = async (orderId: string) => {
  return Order.findOneAndUpdate(
    { _id: orderId, status: "pending" },
    { $set: { status: "failed" } },
    { returnDocument: "after" }
  );
};

// The kg was already sold to someone else: the payment stays VALID
// but the order must be refunded.
export const markOrderRefundPending = async (orderId: string, session?: ClientSession) => {
  return Order.findOneAndUpdate(
    { _id: orderId, paymentStatus: "paid" },
    { $set: { status: "cancelled", paymentStatus: "refund_pending" } },
    { returnDocument: "after", session }
  );
};

// Count the orders of one batch that were confirmed or moved further.
// The batch delete guard (BR-06) uses this: a batch with real buyers
// must never be deleted. Cancelled/failed orders do not block deletion.
export const countCommittedOrdersByBatch = async (batchId: string) => {
  return Order.countDocuments({
    batchId,
    status: { $in: ["confirmed", "dispatched", "delivered"] },
  });
};

// Orders that still hold stock (a reservation) or can still be paid.
// The batch delete guard uses this: deleting now would orphan a payment.
export const countActiveOrdersByBatch = async (batchId: string) => {
  return Order.countDocuments({
    batchId,
    $or: [{ inventoryStatus: "reserved" }, { status: "pending" }],
  });
};

// When the operator changes a batch status, its orders follow (BR-09).
export const syncOrdersWithBatchStatus = async (
  batchId: string,
  batchStatus: "dispatched" | "delivered" | "cancelled"
) => {
  if (batchStatus === "dispatched") {
    return Order.updateMany({ batchId, status: "confirmed" }, { $set: { status: "dispatched" } });
  }

  if (batchStatus === "delivered") {
    return Order.updateMany({ batchId, status: "dispatched" }, { $set: { status: "delivered" } });
  }

  // Cancelled harvest: unpaid reservations go back to the pool...
  const pending = await Order.find({ batchId, status: "pending" }).select(
    "_id batchId quantityKg"
  );
  for (const order of pending) {
    await releaseStockForOrder(order.batchId, order._id, order.quantityKg ?? 0);
    await Order.updateOne(
      { _id: order._id, status: "pending" },
      { $set: { status: "cancelled", inventoryStatus: "released" } }
    );
  }

  // ...while paid orders wait for their refund.
  return Order.updateMany(
    { batchId, status: "confirmed" },
    { $set: { status: "cancelled", paymentStatus: "refund_pending" } }
  );
};

// One page of a batch's orders (operator buyer list).
// The caller must check batch ownership BEFORE calling this.
export const getOrdersByBatch = async (batchId: string, page = 1, limit = 10) => {
  const filter = { batchId };

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Order.countDocuments(filter),
  ]);

  return { orders, ...paginationMeta(total, page, limit) };
};

// Revenue of one batch over ALL its paid orders (not just the visible page).
export const getPaidRevenueByBatch = async (batchId: string) => {
  const [result] = await Order.aggregate([
    { $match: { batchId: new mongoose.Types.ObjectId(batchId), paymentStatus: "paid" } },
    { $group: { _id: null, total: { $sum: "$totalAmount" } } },
  ]);

  return result?.total ?? 0;
};

// Orders per month for the admin chart.
// $year + $month group the orders into calendar months.
export const getOrdersPerMonth = async () => {
  const rows = await Order.aggregate([
    {
      $group: {
        _id: { year: { $year: "$createdAt" }, month: { $month: "$createdAt" } },
        orders: { $sum: 1 },
      },
    },
    { $sort: { "_id.year": 1, "_id.month": 1 } },
  ]);

  // Turn { _id: { year, month }, orders } into { month: "2026-06", orders }.
  return rows.map((row) => ({
    month: `${row._id.year}-${String(row._id.month).padStart(2, "0")}`,
    orders: row.orders,
  }));
};

// The batch fields the order rules need.
type OrderableBatch = {
  status?: string | null;
  harvestDate?: Date | null;
  minOrderKg?: number | null;
  availableKg?: number | null;
};

// BR-02 + BR-03 as a pure function, so the rules can be tested without a
// database. Returns the client error, or null when the order is allowed.
export const checkOrderable = (
  batch: OrderableBatch,
  quantityKg: number,
  now = Date.now()
): { statusCode: number; message: string } | null => {
  if (batch.status !== "open") {
    return { statusCode: 400, message: "This batch is not open for orders" };
  }
  // The harvest day itself is inclusive; the next Dhaka day is too late.
  if (isHarvestExpired(batch.harvestDate, new Date(now))) {
    return { statusCode: 400, message: "Orders are closed: the harvest date has passed" };
  }

  if (!Number.isInteger(quantityKg) || quantityKg < (batch.minOrderKg ?? 0)) {
    return {
      statusCode: 400,
      message: `quantityKg must be a whole number of at least ${batch.minOrderKg} kg`,
    };
  }
  if (quantityKg > (batch.availableKg ?? 0)) {
    return { statusCode: 400, message: `Only ${batch.availableKg} kg left in this batch` };
  }

  return null;
};

// What the buyer sends when placing a pre-order.
export type OrderInput = {
  batchId: string;
  quantityKg: number;
  buyerPhone: string;
  deliveryDistrict: string;
  deliveryAddress: string;
};

// Create a pre-order for the logged-in buyer.
// Every price and identity value is taken from the database,
// never from the request body.
export const createOrder = async (data: OrderInput, buyerEmail: string) => {
  const buyer = await getUserByEmail(buyerEmail);
  if (!buyer) throw httpError(404, "User not found");

  const batch = await getBatchById(data.batchId);
  if (!batch) throw httpError(404, "Batch not found");

  // BR-02 + BR-03: open batch, harvest not passed, whole kg inside the range.
  const problem = checkOrderable(batch, data.quantityKg);
  if (problem) throw httpError(problem.statusCode, problem.message);

  // BR-04: the total is always calculated here on the server.
  const pricePerKg = batch.pricePerKg ?? 0;
  const deliveryCharge = batch.deliveryCharge ?? 0;
  const totalAmount = data.quantityKg * pricePerKg + deliveryCharge;

  const order = await Order.create({
    batchId: batch._id,

    // Snapshot copied from the batch at order time.
    batchTitle: batch.title ?? "",
    cropName: batch.cropName ?? "",
    image: batch.image ?? "",
    harvestDate: batch.harvestDate ?? new Date(),
    operatorEmail: batch.operatorEmail ?? "",
    farmName: batch.farmName ?? "",

    // Buyer identity from the token user, contact details from the form.
    buyerName: buyer.name ?? "",
    buyerEmail: buyer.email ?? buyerEmail,
    buyerPhone: data.buyerPhone,
    deliveryAddress: data.deliveryAddress,
    deliveryDistrict: data.deliveryDistrict,

    // Numbers copied from the batch + the server-calculated total.
    quantityKg: data.quantityKg,
    pricePerKg,
    deliveryCharge,
    totalAmount,

    // A new pre-order always starts unpaid.
    status: "pending",
    paymentStatus: "unpaid",
    inventoryStatus: "none",
    tranId: generateTranId(),
  });

  // Reserve the kg immediately with one atomic update. When it fails (another
  // buyer took the last kg in the meantime) the order is kept as failed
  // history instead of overselling the batch.
  const reserved = await reserveStockForOrder(batch._id, order._id, data.quantityKg);
  if (!reserved) {
    await Order.findByIdAndUpdate(order._id, { $set: { status: "failed" } });
    throw httpError(400, "Not enough kg left in this batch");
  }

  const reservedOrder = await Order.findByIdAndUpdate(
    order._id,
    { $set: { inventoryStatus: "reserved" } },
    { returnDocument: "after" }
  );

  return reservedOrder ?? order;
};

// Set the inventory state of one order (idempotent by nature).
export const setOrderInventoryStatus = async (
  orderId: string,
  inventoryStatus: "none" | "reserved" | "consumed" | "released",
  session?: ClientSession
) => {
  return Order.findByIdAndUpdate(
    orderId,
    { $set: { inventoryStatus } },
    { returnDocument: "after", session }
  );
};

// Confirmed (paid) kg per batch - used for the reserved/confirmed numbers.
export const getConfirmedKgByBatchIds = async (
  batchIds: mongoose.Types.ObjectId[]
): Promise<Map<string, number>> => {
  if (batchIds.length === 0) return new Map();

  const rows: Array<{ _id: mongoose.Types.ObjectId; kg: number }> = await Order.aggregate([
    { $match: { batchId: { $in: batchIds }, paymentStatus: "paid" } },
    { $group: { _id: "$batchId", kg: { $sum: "$quantityKg" } } },
  ]);

  return new Map(rows.map((row) => [String(row._id), row.kg]));
};
