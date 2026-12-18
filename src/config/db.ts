import mongoose from "mongoose";
import { env } from "./env.js";

// The API and the Next.js app (BetterAuth) MUST use the same database
// name, otherwise users are written to one place and read from another.
export const DB_NAME = "krishihat";

// Connect to MongoDB once when the server starts.
// We use async/await so the server waits for the database
// before accepting requests.
export const connectDB = async (): Promise<void> => {
  try {
    // dbName overrides any path inside the URI,
    // so the name is explicit and never falls back to "test".
    await mongoose.connect(env.MONGODB_URI, { dbName: DB_NAME });
    console.log(`MongoDB connected (database: ${DB_NAME})`);
  } catch (error) {
    // error is "unknown" in strict TS, so we narrow it first.
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("MongoDB connection failed:", message);
    // Stop the server so a broken database is impossible to miss.
    process.exit(1);
  }
};
