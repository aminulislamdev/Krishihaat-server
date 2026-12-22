import mongoose from "mongoose";
import { startOfDhakaDay } from "../../utils/harvestDate.js";
import { httpError } from "../../utils/httpError.js";
import { paginationMeta } from "../../utils/query.js";
import { getCropById } from "../crop/crop.service.js";
import {
  countActiveOrdersByBatch,
  countCommittedOrdersByBatch,
  getConfirmedKgByBatchIds,
  getOrdersByBatch,
  getPaidRevenueByBatch,
  syncOrdersWithBatchStatus,
} from "../order/order.service.js";
import { getUserByEmail } from "../user/user.service.js";
import Batch from "./batch.model.js";

// Soft-deleted batches stay in MongoDB for history but are never returned
// by the active listings or lookups. $ne:true also matches legacy rows that
// predate the field.
const ACTIVE_BATCH = { isDeleted: { $ne: true } };

// Count the batches that use one crop.
// The crop delete guard (BR-07) needs this: a crop that is used
// by any batch can never be deleted, only deactivated.
// Soft-deleted batches still count - their history references the crop.
export const countBatchesByCrop = async (cropId: string) => {
  return Batch.countDocuments({ cropId });
};

// Fields the public marketplace may see. operatorEmail is private, and
// __v / the stock ledger must never leave the server.
// Operator and admin endpoints keep returning the full documents.
export const PUBLIC_BATCH_FIELDS =
  "_id cropId cropName category title description image district harvestDate totalKg availableKg pricePerKg minOrderKg deliveryCharge status operatorName farmName createdAt";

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
  newest: { createdAt: -1 },
  "price-asc": { pricePerKg: 1 },
  "price-desc": { pricePerKg: -1 },
  "harvest-soonest": { harvestDate: 1 },
};

// Sort options the operator My Batches list may ask for (whitelist).
export const OPERATOR_BATCH_SORTS = [
  "newest",
  "oldest",
  "harvest-soonest",
  "price-asc",
  "price-desc",
] as const;

const OPERATOR_SORT_OPTIONS: Record<string, Record<string, 1 | -1>> = {
  newest: { createdAt: -1 },
  oldest: { createdAt: 1 },
  "harvest-soonest": { harvestDate: 1 },
  "price-asc": { pricePerKg: 1 },
  "price-desc": { pricePerKg: -1 },
};

// Public list of open batches with search, filter, sort and pagination.
export const getBatches = async (query: BatchQuery) => {
  const { search, category, district, sort, page = 1, limit = 9 } = query;

  // Buyers only see active batches that are still open AND whose harvest day
  // in Asia/Dhaka has not passed (expired harvests are hidden from listings).
  const filter: Record<string, unknown> = {
    status: "open",
    ...ACTIVE_BATCH,
    harvestDate: { $gte: startOfDhakaDay(new Date()) },
  };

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

  // No sort chosen -> newest first, so freshly listed harvests lead.
  const sortBy = SORT_OPTIONS[sort ?? ""] ?? SORT_OPTIONS.newest;

  // Count and page are independent, so they run in parallel.
  const [batches, total] = await Promise.all([
    Batch.find(filter)
      // Public endpoint: never return operatorEmail or internal fields.
      .select(PUBLIC_BATCH_FIELDS)
      .sort(sortBy)
      .skip((page - 1) * limit)
      .limit(limit),
    Batch.countDocuments(filter),
  ]);

  return { batches, total, page, totalPages: Math.ceil(total / limit) };
};

// One batch by id, full document.
// Used internally (order creation copies operatorEmail and prices),
// and by the public controller only through getPublicBatchById below.
// Returns null for an invalid id or a missing batch.
export const getBatchById = async (id: string) => {
  // A malformed id would make Mongoose throw a cast error.
  if (!mongoose.isValidObjectId(id)) return null;

  // A soft-deleted batch is gone for every active flow (including orders).
  return Batch.findOne({ _id: id, ...ACTIVE_BATCH });
};

// Public details page: the same check without the private fields.
export const getPublicBatchById = async (id: string) => {
  if (!mongoose.isValidObjectId(id)) return null;

  return Batch.findOne({ _id: id, ...ACTIVE_BATCH }).select(PUBLIC_BATCH_FIELDS);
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

// One page of the logged-in operator's own batches (dashboard list).
// The email comes from the token, so one operator can never
// see another operator's batches.
export const getOperatorBatches = async (
  operatorEmail: string,
  status?: string,
  page = 1,
  limit = 10,
  search?: string,
  sort?: string
) => {
  const filter: Record<string, unknown> = { operatorEmail, ...ACTIVE_BATCH };

  if (status) {
    filter.status = status;
  }

  // Search matches the batch title or the crop name (escaped input).
  if (search?.trim()) {
    const safeSearch = escapeRegex(search.trim());
    filter.$or = [
      { title: { $regex: safeSearch, $options: "i" } },
      { cropName: { $regex: safeSearch, $options: "i" } },
    ];
  }

  const sortBy = OPERATOR_SORT_OPTIONS[sort ?? ""] ?? OPERATOR_SORT_OPTIONS.newest;

  const [batches, total] = await Promise.all([
    Batch.find(filter)
      .sort(sortBy)
      .skip((page - 1) * limit)
      .limit(limit),
    Batch.countDocuments(filter),
  ]);

  // reserved = kg no longer available (pending reservations + paid sales);
  // confirmed = the paid part of it.
  const confirmedByBatch = await getConfirmedKgByBatchIds(batches.map((batch) => batch._id));

  return {
    batches: batches.map((batch) => ({
      ...batch.toObject(),
      reservedKg: (batch.totalKg ?? 0) - (batch.availableKg ?? 0),
      confirmedKg: confirmedByBatch.get(String(batch._id)) ?? 0,
    })),
    ...paginationMeta(total, page, limit),
  };
};

// One batch of the logged-in operator (edit form pre-fill).
// The ownership filter means another operator's batch is simply
// "not found" - it never reveals that the id exists.
export const getOperatorBatchById = async (operatorEmail: string, id: string) => {
  if (!mongoose.isValidObjectId(id)) return null;

  return Batch.findOne({ _id: id, operatorEmail, ...ACTIVE_BATCH });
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

  // BR-06: totalKg can never drop below the reserved kg (pending reservations
  // + paid sales). Instead of a read-modify-write (which could overwrite a
  // concurrent reservation/payment), totalKg and availableKg are adjusted
  // together with $inc: the reserved kg stays exactly the same.
  const delta = updates.totalKg !== undefined ? updates.totalKg - (batch.totalKg ?? 0) : 0;
  if (delta !== 0) delete setFields.totalKg;

  if (delta < 0 && (batch.availableKg ?? 0) < -delta) {
    const reservedKg = (batch.totalKg ?? 0) - (batch.availableKg ?? 0);
    throw httpError(400, `totalKg cannot be less than the ${reservedKg} kg already reserved`);
  }

  // The condition repeats ownership + open state, so a batch that was
  // dispatched in the meantime cannot be edited by accident.
  const condition: Record<string, unknown> = { _id: id, operatorEmail, status: "open" };
  if (delta < 0) {
    // The atomic guard against reducing capacity below reserved kg.
    condition.availableKg = { $gte: -delta };
  }

  const update: Record<string, unknown> = {};
  if (Object.keys(setFields).length > 0) update.$set = setFields;
  if (delta !== 0) update.$inc = { totalKg: delta, availableKg: delta };

  if (Object.keys(update).length === 0) {
    throw httpError(400, "Nothing to update");
  }

  const updated = await Batch.findOneAndUpdate(condition, update, {
    returnDocument: "after",
    runValidators: true,
  });

  if (!updated) {
    // The pre-check passed but the batch changed meanwhile (or the new
    // totalKg is below reserved kg).
    throw httpError(409, "The batch changed while saving. Refresh and try again.");
  }

  return updated;
};

// Soft-delete one own batch (BR-06: only when no confirmed orders exist).
// Returns null when the id is invalid or the batch is not the operator's.
// Orders and payment records are never touched - the batch document stays
// in MongoDB and only disappears from the active app lists.
export const deleteBatch = async (operatorEmail: string, id: string) => {
  const batch = await getOperatorBatchById(operatorEmail, id);
  if (!batch) return null;

  // A batch with paid buyers can never be deleted - 409.
  const committedOrders = await countCommittedOrdersByBatch(id);
  if (committedOrders > 0) {
    throw httpError(409, "This batch has confirmed orders and cannot be deleted");
  }

  // Unpaid orders may still hold reserved kg (or be paid later), so they must
  // be resolved before the batch disappears.
  const activeOrders = await countActiveOrdersByBatch(id);
  if (activeOrders > 0) {
    throw httpError(409, "This batch has active reservations. Wait for them to finish or cancel them first.");
  }

  // Expired batches are NOT auto-deleted; this only runs on the operator's
  // explicit request.
  batch.isDeleted = true;
  batch.deletedAt = new Date();
  await batch.save();

  return batch;
};

// The only allowed status changes (BR-09).
// Everything not listed here is rejected.
const ALLOWED_TRANSITIONS: Record<string, readonly string[]> = {
  open: ["dispatched", "cancelled"],
  dispatched: ["delivered"],
  delivered: [],
  cancelled: [],
};

// Pure rule, exported so it can be tested without a database.
export const canTransitionBatchStatus = (currentStatus: string, nextStatus: string): boolean =>
  (ALLOWED_TRANSITIONS[currentStatus] ?? []).includes(nextStatus);

// Move one own batch to its next status and let all its orders follow.
export const updateBatchStatus = async (operatorEmail: string, id: string, newStatus: string) => {
  const batch = await getOperatorBatchById(operatorEmail, id);
  if (!batch) return null;

  const currentStatus = batch.status ?? "open";

  if (!canTransitionBatchStatus(currentStatus, newStatus)) {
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

// One page of the buyer list of one own batch, with a summary for the header.
// Ownership is checked first - another operator's batch is a 404.
export const getBatchOrdersForOperator = async (
  requesterEmail: string,
  id: string,
  page = 1,
  limit = 10,
  isAdmin = false
) => {
  // Admins may inspect any batch; operators only their own (404 otherwise).
  const batch = isAdmin ? await getBatchById(id) : await getOperatorBatchById(requesterEmail, id);
  if (!batch) return null;

  // The summary covers ALL orders of the batch, not just the visible page.
  const [orderPage, revenue, confirmedByBatch] = await Promise.all([
    getOrdersByBatch(id, page, limit),
    getPaidRevenueByBatch(id),
    getConfirmedKgByBatchIds([batch._id]),
  ]);

  // Reserved = kg removed from the pool (pending reservations + paid sales).
  const reservedKg = (batch.totalKg ?? 0) - (batch.availableKg ?? 0);

  const summary = {
    totalOrders: orderPage.total,
    // Kept for existing clients: kg sold/reserved of the batch.
    totalKgSold: reservedKg,
    kgLeft: batch.availableKg ?? 0,
    revenue,
    // Explicit inventory numbers for the operator/admin UI.
    totalKg: batch.totalKg ?? 0,
    availableKg: batch.availableKg ?? 0,
    reservedKg,
    confirmedKg: confirmedByBatch.get(String(batch._id)) ?? 0,
  };

  return { batch, ...orderPage, summary };
};

// Batch numbers for the operator dashboard (one aggregation pipeline).
// Revenue is added by the operator module.
export const getOperatorBatchStats = async (operatorEmail: string) => {
  const [batchStats] = await Batch.aggregate([
    // 1. Only this operator's active batches.
    { $match: { operatorEmail, isDeleted: { $ne: true } } },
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

  // No batches yet -> zeros so the dashboard still renders.
  return {
    totalBatches: batchStats?.totalBatches ?? 0,
    openBatches: batchStats?.openBatches ?? 0,
    totalKgSold: batchStats?.totalKgSold ?? 0,
  };
};

// ---- Inventory reservation ledger -----------------------------------------
// availableKg is the single source of truth for free stock:
// reservedKg (total - available) includes pending reservations AND confirmed
// sales, while confirmedKg is the paid subset.

// Hold kg for a new order - ONE atomic conditional update, so concurrent
// orders can never push availableKg below 0 (no overselling).
// Returns the updated batch, or null when the kg is gone or the batch closed.
export const reserveStockForOrder = async (
  batchId: mongoose.Types.ObjectId,
  orderId: mongoose.Types.ObjectId,
  quantityKg: number,
  session?: mongoose.ClientSession
) => {
  return Batch.findOneAndUpdate(
    {
      _id: batchId,
      status: "open",
      isDeleted: { $ne: true },
      // The harvest day itself is inclusive (Asia/Dhaka).
      harvestDate: { $gte: startOfDhakaDay(new Date()) },
      availableKg: { $gte: quantityKg },
      reservedOrderIds: { $ne: orderId },
    },
    { $inc: { availableKg: -quantityKg }, $addToSet: { reservedOrderIds: orderId } },
    { returnDocument: "after", session }
  );
};

// Return a reservation to the pool. Idempotent: only a reserved and NOT
// consumed order can be released, so a paid order is never released.
export const releaseStockForOrder = async (
  batchId: mongoose.Types.ObjectId,
  orderId: mongoose.Types.ObjectId,
  quantityKg: number,
  session?: mongoose.ClientSession
) => {
  return Batch.findOneAndUpdate(
    { _id: batchId, reservedOrderIds: orderId, consumedOrderIds: { $ne: orderId } },
    { $inc: { availableKg: quantityKg }, $pull: { reservedOrderIds: orderId } },
    { returnDocument: "after", session }
  );
};

// Turn a reservation into a confirmed sale WITHOUT touching availableKg.
// Idempotent: the consumed ledger makes a webhook retry a no-op.
export const consumeStockForOrder = async (
  batchId: mongoose.Types.ObjectId,
  orderId: mongoose.Types.ObjectId,
  session?: mongoose.ClientSession
) => {
  return Batch.findOneAndUpdate(
    { _id: batchId, reservedOrderIds: orderId, consumedOrderIds: { $ne: orderId } },
    { $addToSet: { consumedOrderIds: orderId } },
    { returnDocument: "after", session }
  );
};

// True when this order's kg was already taken from the batch: either the
// reservation was consumed, or it is a legacy order deducted after payment.
export const hasStockBeenTaken = async (
  batchId: mongoose.Types.ObjectId,
  orderId: mongoose.Types.ObjectId,
  session?: mongoose.ClientSession
) => {
  const found = await Batch.findOne({
    _id: batchId,
    $or: [{ consumedOrderIds: orderId }, { stockDeductedOrderIds: orderId }],
  }).session(session ?? null);

  return Boolean(found);
};

// Admin overview: one page of every batch of every operator (read-only).
export const getAdminBatches = async (status?: string, page = 1, limit = 10) => {
  const filter: Record<string, unknown> = { ...ACTIVE_BATCH };

  if (status) {
    filter.status = status;
  }

  const [batches, total] = await Promise.all([
    Batch.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Batch.countDocuments(filter),
  ]);

  return { batches, ...paginationMeta(total, page, limit) };
};

// Total number of active batches on the platform (admin overview card).
export const countAllBatches = async () => {
  return Batch.countDocuments(ACTIVE_BATCH);
};
