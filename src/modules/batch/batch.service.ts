import mongoose from "mongoose";
import { httpError } from "../../utils/httpError.js";
import { getCropById } from "../crop/crop.service.js";
import {
  countCommittedOrdersByBatch,
  getOrdersByBatch,
  syncOrdersWithBatchStatus,
} from "../order/order.service.js";
import { getOperatorRevenue } from "../payment/payment.service.js";
import { getUserByEmail } from "../user/user.service.js";
import Batch from "./batch.model.js";

// Count the batches that use one crop.
// The crop delete guard (BR-07) needs this: a crop that is used
// by any batch can never be deleted, only deactivated.
export const countBatchesByCrop = async (cropId: string) => {
  return Batch.countDocuments({ cropId });
};

// The filters the public list accepts.
export type BatchQuery = {
  search?: string;
  category?: string;
  district?: string;
  sort?: string;
  page?: number;
  limit?: number;
};

// Escape regex characters, so search text like "(" can never
// break the query or inject a pattern.
const escapeRegex = (text: string) => {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

// Sort options the client may ask for (a whitelist - raw input is never
// passed to sort()). Field value 1 = ascending, -1 = descending.
const SORT_OPTIONS: Record<string, Record<string, 1 | -1>> = {
  "price-asc": { pricePerKg: 1 },
  "price-desc": { pricePerKg: -1 },
  "harvest-soonest": { harvestDate: 1 },
};

// Public list of open batches with search, filter, sort and pagination.
export const getBatches = async (query: BatchQuery) => {
  const { search, category, district, sort, page = 1, limit = 9 } = query;

  // Buyers only see batches that are still open.
  const filter: Record<string, unknown> = { status: "open" };

  if (search && search.trim()) {
    const safeSearch = escapeRegex(search.trim());

    // Search matches the batch title OR the crop name, case-insensitive.
    filter.$or = [
      { title: { $regex: safeSearch, $options: "i" } },
      { cropName: { $regex: safeSearch, $options: "i" } },
    ];
  }

  if (category) filter.category = category;
  if (district) filter.district = district;

  const sortBy = SORT_OPTIONS[sort ?? ""] ?? SORT_OPTIONS["harvest-soonest"];

  // Count and page are independent, so they run in parallel.
  const [batches, total] = await Promise.all([
    Batch.find(filter)
      .sort(sortBy)
      .skip((page - 1) * limit)
      .limit(limit),
    Batch.countDocuments(filter),
  ]);

  return { batches, total, page, totalPages: Math.ceil(total / limit) };
};

// One batch by id (public details page).
// Returns null for an invalid id or a missing batch, so the
// controller can answer with one clean 404.
export const getBatchById = async (id: string) => {
  // A malformed id would make Mongoose throw a cast error.
  if (!mongoose.isValidObjectId(id)) return null;

  return Batch.findById(id);
};

// Shape of the data a verified operator sends to create a batch.
export type BatchInput = {
  cropId: string;
  title: string;
  description: string;
  image: string;
  district: string;
  harvestDate: Date;
  totalKg: number;
  pricePerKg: number;
  minOrderKg: number;
  deliveryCharge: number;
};

// Create a harvest batch for a verified operator.
// The operator identity always comes from the token email.
export const createBatch = async (data: BatchInput, operatorEmail: string) => {
  const operator = await getUserByEmail(operatorEmail);
  if (!operator) throw httpError(404, "Operator not found");

  // BR-01: only an existing, active crop can be used.
  const crop = await getCropById(data.cropId);
  if (!crop || !crop.isActive) {
    throw httpError(400, "Crop not found or inactive");
  }

  return Batch.create({
    ...data,
    // Copied from the crop so the batch keeps its history.
    // (The crop schema requires both, so the fallback never triggers.)
    cropName: crop.name ?? "",
    category: crop.category ?? "",
    // Nothing is sold yet.
    availableKg: data.totalKg,
    status: "open",
    // Copied from the logged-in operator, never from the request body.
    operatorName: operator.name ?? "",
    operatorEmail: operatorEmail, // the email we looked the operator up with
    farmName: operator.farmName ?? "",
  });
};

// The logged-in operator's own batches (dashboard list).
// The email comes from the token, so one operator can never
// see another operator's batches.
export const getOperatorBatches = async (operatorEmail: string, status?: string) => {
  const filter: Record<string, unknown> = { operatorEmail };

  if (status) {
    filter.status = status;
  }

  // Newest first.
  return Batch.find(filter).sort({ createdAt: -1 });
};

// One batch of the logged-in operator (edit form pre-fill).
// The ownership filter means another operator's batch is simply
// "not found" - it never reveals that the id exists.
export const getOperatorBatchById = async (operatorEmail: string, id: string) => {
  if (!mongoose.isValidObjectId(id)) return null;

  return Batch.findOne({ _id: id, operatorEmail });
};

// Fields an operator may change on an open batch.
// cropId is NOT editable: the crop identity of a harvest is fixed.
export type BatchUpdateInput = {
  title?: string;
  description?: string;
  image?: string;
  district?: string;
  harvestDate?: Date;
  totalKg?: number;
  pricePerKg?: number;
  minOrderKg?: number;
  deliveryCharge?: number;
};

// Update one own batch (BR-06: only while open).
export const updateBatch = async (
  operatorEmail: string,
  id: string,
  updates: BatchUpdateInput
) => {
  const batch = await getOperatorBatchById(operatorEmail, id);
  if (!batch) return null;

  // BR-06: a batch that already left the farm cannot be edited.
  if (batch.status !== "open") {
    throw httpError(400, "Only open batches can be edited");
  }

  const setFields: Record<string, unknown> = { ...updates };

  // BR-06: totalKg can never drop below the kg already sold.
  // availableKg is recalculated so the sold kg stays exactly the same.
  if (updates.totalKg !== undefined) {
    const soldKg = (batch.totalKg ?? 0) - (batch.availableKg ?? 0);

    if (updates.totalKg < soldKg) {
      throw httpError(400, `totalKg cannot be less than the ${soldKg} kg already sold`);
    }

    setFields.availableKg = updates.totalKg - soldKg;
  }

  // The condition repeats ownership + open state, so a batch that was
  // dispatched in the meantime cannot be edited by accident.
  return Batch.findOneAndUpdate(
    { _id: id, operatorEmail, status: "open" },
    { $set: setFields },
    { returnDocument: "after", runValidators: true }
  );
};

// Delete one own batch (BR-06: only when no confirmed orders exist).
// Returns null when the id is invalid or the batch is not the operator's.
export const deleteBatch = async (operatorEmail: string, id: string) => {
  const batch = await getOperatorBatchById(operatorEmail, id);
  if (!batch) return null;

  // A batch with paid buyers can never be deleted - 409.
  const committedOrders = await countCommittedOrdersByBatch(id);
  if (committedOrders > 0) {
    throw httpError(409, "This batch has confirmed orders and cannot be deleted");
  }

  await batch.deleteOne();
  return batch;
};

// The only allowed status changes (BR-09).
// Everything not listed here is rejected.
const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  open: ["dispatched", "cancelled"],
  dispatched: ["delivered"],
  delivered: [],
  cancelled: [],
};

// Move one own batch to its next status and let all its orders follow.
export const updateBatchStatus = async (operatorEmail: string, id: string, newStatus: string) => {
  const batch = await getOperatorBatchById(operatorEmail, id);
  if (!batch) return null;

  const currentStatus = batch.status ?? "open";
  const allowed = ALLOWED_TRANSITIONS[currentStatus] ?? [];

  if (!allowed.includes(newStatus)) {
    throw httpError(400, `Cannot change a batch from ${currentStatus} to ${newStatus}`);
  }

  // The condition repeats the current status, so a batch that changed
  // in the meantime (e.g. two clicks) cannot be moved twice.
  const updated = await Batch.findOneAndUpdate(
    { _id: id, operatorEmail, status: currentStatus },
    { $set: { status: newStatus } },
    { returnDocument: "after" }
  );

  if (!updated) {
    throw httpError(409, "The batch was changed by someone else. Please refresh.");
  }

  // Every order of the batch follows the batch status.
  await syncOrdersWithBatchStatus(id, newStatus as "dispatched" | "delivered" | "cancelled");

  return updated;
};

// The buyer list of one own batch, with a summary for the header.
// Ownership is checked first - another operator's batch is a 404.
export const getBatchOrdersForOperator = async (operatorEmail: string, id: string) => {
  const batch = await getOperatorBatchById(operatorEmail, id);
  if (!batch) return null;

  const orders = await getOrdersByBatch(id);

  // Revenue only counts money that was really paid.
  const revenue = orders
    .filter((order) => order.paymentStatus === "paid")
    .reduce((sum, order) => sum + (order.totalAmount ?? 0), 0);

  const summary = {
    totalOrders: orders.length,
    // Kg sold is exactly the kg removed from the batch capacity.
    totalKgSold: (batch.totalKg ?? 0) - (batch.availableKg ?? 0),
    kgLeft: batch.availableKg ?? 0,
    revenue,
  };

  return { batch, orders, summary };
};

// Numbers for the operator dashboard cards.
// The batch numbers come from one MongoDB aggregation pipeline,
// the revenue from the payment module (VALID payments only).
export const getOperatorStats = async (operatorEmail: string) => {
  const [batchStats] = await Batch.aggregate([
    // 1. Only this operator's batches.
    { $match: { operatorEmail } },
    // 2. One row with all three numbers.
    {
      $group: {
        _id: null,
        totalBatches: { $sum: 1 },
        openBatches: { $sum: { $cond: [{ $eq: ["$status", "open"] }, 1, 0] } },
        // Sold kg of each batch = totalKg - availableKg.
        totalKgSold: { $sum: { $subtract: ["$totalKg", "$availableKg"] } },
      },
    },
  ]);

  const totalRevenue = await getOperatorRevenue(operatorEmail);

  // No batches yet -> zeros so the dashboard still renders.
  return {
    totalBatches: batchStats?.totalBatches ?? 0,
    openBatches: batchStats?.openBatches ?? 0,
    totalKgSold: batchStats?.totalKgSold ?? 0,
    totalRevenue,
  };
};

// Reduce the available kg after a validated payment.
// ONE atomic conditional update: MongoDB checks the condition and
// subtracts in the same operation, so two buyers paying for the last
// kg can never push availableKg below 0.
// Returns null when there is not enough kg left.
export const reduceAvailableKg = async (batchId: string, quantityKg: number) => {
  return Batch.findOneAndUpdate(
    { _id: batchId, status: "open", availableKg: { $gte: quantityKg } },
    { $inc: { availableKg: -quantityKg } },
    { returnDocument: "after" }
  );
};

// Admin overview: every batch of every operator (read-only).
export const getAdminBatches = async (status?: string) => {
  const filter: Record<string, unknown> = {};

  if (status) {
    filter.status = status;
  }

  return Batch.find(filter).sort({ createdAt: -1 });
};

// Total number of batches on the platform (admin overview card).
export const countAllBatches = async () => {
  return Batch.countDocuments({});
};
