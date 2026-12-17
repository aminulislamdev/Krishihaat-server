import mongoose from "mongoose";
import { httpError } from "../../utils/httpError.js";
import { generateTranId } from "../../utils/tranId.js";
import { getBatchById } from "../batch/batch.service.js";
import { getUserByEmail } from "../user/user.service.js";
import Order from "./order.model.js";

// Get all orders of one buyer, newest first.
// The email always comes from the token (req.user.email),
// so a buyer can never see someone else's orders.
export const getMyOrders = async (buyerEmail: string, status?: string) => {
  const filter: Record<string, unknown> = { buyerEmail };

  if (status) {
    filter.status = status;
  }

  return Order.find(filter).sort({ createdAt: -1 });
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
export const getOrderById = async (orderId: string) => {
  if (!mongoose.isValidObjectId(orderId)) return null;

  return Order.findById(orderId);
};

// Move an order to confirmed/paid.
// The paymentStatus condition makes this safe to call twice:
// only the first call changes the document, the second returns null.
export const markOrderPaid = async (orderId: string) => {
  return Order.findOneAndUpdate(
    { _id: orderId, paymentStatus: { $ne: "paid" } },
    { $set: { status: "confirmed", paymentStatus: "paid" } },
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
export const markOrderRefundPending = async (orderId: string) => {
  return Order.findOneAndUpdate(
    { _id: orderId, paymentStatus: "paid" },
    { $set: { status: "cancelled", paymentStatus: "refund_pending" } },
    { returnDocument: "after" }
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

  // Cancelled harvest: paid orders wait for their refund.
  return Order.updateMany(
    { batchId, status: "confirmed" },
    { $set: { status: "cancelled", paymentStatus: "refund_pending" } }
  );
};

// All orders of one batch (operator buyer list).
// The caller must check batch ownership BEFORE calling this.
export const getOrdersByBatch = async (batchId: string) => {
  return Order.find({ batchId }).sort({ createdAt: -1 });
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

  // BR-02: only an open batch before its harvest date can be ordered.
  if (batch.status !== "open") {
    throw httpError(400, "This batch is not open for orders");
  }
  if ((batch.harvestDate?.getTime() ?? 0) < Date.now()) {
    throw httpError(400, "Orders are closed: the harvest date has passed");
  }

  // BR-03: whole number, at least the minimum order, not more than available.
  if (!Number.isInteger(data.quantityKg) || data.quantityKg < (batch.minOrderKg ?? 0)) {
    throw httpError(400, `quantityKg must be a whole number of at least ${batch.minOrderKg} kg`);
  }
  if (data.quantityKg > (batch.availableKg ?? 0)) {
    throw httpError(400, `Only ${batch.availableKg} kg left in this batch`);
  }

  // BR-04: the total is always calculated here on the server.
  const pricePerKg = batch.pricePerKg ?? 0;
  const deliveryCharge = batch.deliveryCharge ?? 0;
  const totalAmount = data.quantityKg * pricePerKg + deliveryCharge;

  return Order.create({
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
    tranId: generateTranId(),
  });
};
