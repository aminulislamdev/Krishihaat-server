import mongoose from "mongoose";
import { env } from "./env.js";

// The API and the Next.js app MUST use the same database name,
// otherwise users are written to one place and read from another.
export const DB_NAME = "krishihat";

// One cached connection promise for the whole process.
// Serverless hosts (Vercel) reuse a module instance between requests,
// and development reloads modules. The cache prevents duplicate
// connections and connection leaks in both cases.
const globalForMongoose = globalThis as typeof globalThis & {
  mongooseConnection?: Promise<typeof mongoose>;
  dbListenersReady?: boolean;
};

// Fail fast instead of buffering every query for 10 seconds when the
// database is not reachable. The request guard checks the connection
// first, so a query should never run while disconnected.
mongoose.set("bufferCommands", false);

// Log lifecycle changes once, even if this module is re-imported.
if (!globalForMongoose.dbListenersReady) {
  globalForMongoose.dbListenersReady = true;
  mongoose.connection.on("disconnected", () => console.warn("[db] disconnected"));
  mongoose.connection.on("reconnected", () => console.log("[db] reconnected"));
  mongoose.connection.on("error", (error) => console.error("[db] error:", error.message));
}

// Connect to MongoDB, or reuse the existing connection.
// Throws when the connection fails; callers decide what to answer.
export const connectDB = async (): Promise<void> => {
  // 1 = connected: nothing to do.
  if (mongoose.connection.readyState === 1) return;

  if (!env.MONGODB_URI) {
    throw new Error("MONGODB_URI is missing in the environment");
  }

  if (!globalForMongoose.mongooseConnection) {
    // dbName overrides any path inside the URI, so the name never
    // falls back to "test". The 5s selection timeout fails quickly
    // when Atlas is unreachable instead of hanging the request.
    globalForMongoose.mongooseConnection = mongoose.connect(env.MONGODB_URI, {
      dbName: DB_NAME,
      serverSelectionTimeoutMS: 5000,
    });
  }

  try {
    await globalForMongoose.mongooseConnection;
    console.log(`MongoDB connected (database: ${DB_NAME})`);
  } catch (error) {
    // Drop the failed promise so the next request can try again.
    globalForMongoose.mongooseConnection = undefined;
    const message = error instanceof Error ? error.message : "Unknown error";
    // The message may name a host or user, so it only goes to the log.
    console.error("MongoDB connection failed:", message);
    throw error;
  }
};

// True when a query can run right now.
export const isDBConnected = (): boolean => mongoose.connection.readyState === 1;
