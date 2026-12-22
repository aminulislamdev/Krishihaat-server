import mongoose from "mongoose";

// The only roles an account can have (registration can create user/operator,
// the seed provisions admin).
export const USER_ROLES = ["user", "operator", "admin"] as const;

// BetterAuth already stores users in the "user" collection.
// We read that same collection here so the role middlewares can
// check the CURRENT role and verification status from the database.
// strict: false lets BetterAuth keep its own extra fields
// (emailVerified, updatedAt, ...) without schema conflicts.
const userSchema = new mongoose.Schema(
  {
    name: String,
    email: { type: String, unique: true },
    image: String,
    role: { type: String, default: "user" },
    phone: String,
    district: String,
    address: String,
    farmName: String,
    isVerified: { type: Boolean, default: false },
    createdAt: Date,
  },
  { collection: "user", strict: false }
);

const User = mongoose.model("User", userSchema);

export default User;
