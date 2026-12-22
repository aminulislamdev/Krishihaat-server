import mongoose from "mongoose";
import { paginationMeta } from "../../utils/query.js";
import { getBuyerStats } from "../order/order.service.js";
import User from "./user.model.js";

// Only the profile fields we send to the client.
// Auth internals (sessions, accounts) stay on the server.
const PROFILE_FIELDS =
  "_id name email image role phone district address farmName isVerified createdAt";

// Find one user by email.
// The email always comes from the verified token,
// never from the URL or the request body.
export const getUserByEmail = async (email: string) => {
  return User.findOne({ email }).select(PROFILE_FIELDS);
};

// Update only the fields the controller already validated.
// new: true returns the updated document, not the old one.
export const updateUserByEmail = async (email: string, updates: Record<string, string>) => {
  return User.findOneAndUpdate(
    { email },
    { $set: updates },
    { returnDocument: "after", runValidators: true }
  ).select(PROFILE_FIELDS);
};

// Find one user by id (used by admin actions).
export const getUserById = async (id: string) => {
  // A malformed id would make Mongoose throw, so we return null instead.
  if (!mongoose.isValidObjectId(id)) return null;

  return User.findById(id).select(PROFILE_FIELDS);
};

// Verify or unverify an operator account (admin action).
export const setOperatorVerified = async (id: string, isVerified: boolean) => {
  return User.findByIdAndUpdate(id, { $set: { isVerified } }, { returnDocument: "after" }).select(
    PROFILE_FIELDS
  );
};

// The dashboard stats are aggregated from orders, so we delegate
// to the order service (service-to-service, never a model of another module).
export const getMyStats = (email: string) => getBuyerStats(email);

// User counts for the admin dashboard (one aggregation).
export const getUserCounts = async () => {
  const [counts] = await User.aggregate([
    {
      $group: {
        _id: null,
        totalUsers: { $sum: 1 },
        totalOperators: { $sum: { $cond: [{ $eq: ["$role", "operator"] }, 1, 0] } },
        // Operators not verified yet (a missing isVerified counts as pending).
        pendingOperators: {
          $sum: {
            $cond: [
              { $and: [{ $eq: ["$role", "operator"] }, { $ne: ["$isVerified", true] }] },
              1,
              0,
            ],
          },
        },
      },
    },
  ]);

  return {
    totalUsers: counts?.totalUsers ?? 0,
    totalOperators: counts?.totalOperators ?? 0,
    pendingOperators: counts?.pendingOperators ?? 0,
  };
};

// One page of users, optionally filtered by role.
// Used by the admin "Manage Users" page.
export const getAllUsers = async (role?: string, page = 1, limit = 10) => {
  // Build the filter step by step so it stays easy to read.
  const filter: Record<string, string> = {};
  if (role) {
    filter.role = role;
  }

  const [users, total] = await Promise.all([
    // Select only profile fields - auth internals stay on the server.
    User.find(filter)
      .select("name email image role district isVerified farmName phone createdAt")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    User.countDocuments(filter),
  ]);

  return { users, ...paginationMeta(total, page, limit) };
};
