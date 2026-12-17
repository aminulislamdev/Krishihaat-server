import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import mongoose from "mongoose";
import type { Db } from "mongodb";
import { env } from "./env.js";

// We create the auth object AFTER MongoDB is connected,
// because the MongoDB adapter needs the live database connection.
// (That is why this is a function and not a plain object.)
export const createAuth = () => {
  // mongoose.connection.db can be undefined before connecting,
  // so we check it and fail with a clear message.
  if (!mongoose.connection.db) {
    throw new Error("MongoDB must be connected before creating the auth instance");
  }

  // Mongoose ships its own copy of the mongodb driver, so its Db type
  // is a different declaration from the "mongodb" package's Db type.
  // At runtime it is the same database object, so the cast is safe.
  const db = mongoose.connection.db as unknown as Db;

  return betterAuth({
    database: mongodbAdapter(db),
    trustedOrigins: [env.CLIENT_URL],
    emailAndPassword: { enabled: true },
    user: {
      // Extra fields on top of BetterAuth's default user fields.
      // role defaults to "user" and isVerified to false,
      // so a new account can never become an operator/admin by accident.
      additionalFields: {
        role: { type: "string", required: false, defaultValue: "user" },
        phone: { type: "string", required: false },
        district: { type: "string", required: false },
        address: { type: "string", required: false },
        farmName: { type: "string", required: false },
        isVerified: { type: "boolean", required: false, defaultValue: false },
      },
    },
  });
};
