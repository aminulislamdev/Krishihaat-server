import mongoose from "mongoose";
import { countAllBatches } from "../batch/batch.service.js";
import Order from "../order/order.model.js";
import { getOrdersPerMonth } from "../order/order.service.js";
import { getTotalValidRevenue } from "../payment/payment.service.js";
import { getUserCounts } from "../user/user.service.js";

// Every number the admin overview needs, in one response.
export const getAdminStats = async () => {
  // These four queries are independent -> run them together.
  const [userCounts, totalBatches, totalRevenue, ordersPerMonth] = await Promise.all([
    getUserCounts(),
    countAllBatches(),
    getTotalValidRevenue(),
    getOrdersPerMonth(),
  ]);

  return {
    ...userCounts,
    totalBatches,
    totalRevenue,
    // Chart data for the admin dashboard.
    chart: { ordersPerMonth },
  };
};

// Escape regex characters, so search text like "(" can never
// break the query or inject a pattern.
const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export type AdminOrderQuery = {
  search?: string;
  status?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
};

// Every order on the platform, newest first.
// Admin oversight only: this is the one place with no buyer filter.
export const getAdminOrders = async (query: AdminOrderQuery) => {
  const { search, status, from, to, page = 1, limit = 10 } = query;

  const filter: Record<string, unknown> = {};

  if (search?.trim()) {
    const safeSearch = escapeRegex(search.trim());

    // Search matches the buyer name OR the order id.
    const or: Record<string, unknown>[] = [
      { buyerName: { $regex: safeSearch, $options: "i" } },
    ];

    // Mongo ids are ObjectIds, so a text match only works when the
    // pasted id is valid. Anything else searches names only.
    if (mongoose.isValidObjectId(search.trim())) {
      or.push({ _id: new mongoose.Types.ObjectId(search.trim()) });
    }

    filter.$or = or;
  }

  if (status) filter.status = status;

  // Date range on createdAt: the whole first and last day are included.
  if (from || to) {
    const range: Record<string, Date> = {};
    if (from) range.$gte = new Date(from);
    if (to) {
      const end = new Date(to);
      end.setHours(23, 59, 59, 999);
      range.$lte = end;
    }
    filter.createdAt = range;
  }

  // Count and page are independent, so they run in parallel.
  const [orders, total] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Order.countDocuments(filter),
  ]);

  return { orders, total, page, totalPages: Math.ceil(total / limit) };
};

// One order with its full details (admin only, no ownership filter).
// Returns null for a malformed id or an order that does not exist.
export const getAdminOrderById = async (id: string) => {
  if (!mongoose.isValidObjectId(id)) return null;

  return Order.findById(id);
};
