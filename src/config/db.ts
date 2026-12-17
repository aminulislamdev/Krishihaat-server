import mongoose from "mongoose";
import { env } from "./env.js";

// Connect to MongoDB once when the server starts.
// We use async/await so the server waits for the database
// before accepting requests.
export const connectDB = async (): Promise<void> => {
  try {
    await mongoose.connect(env.MONGODB_URI);
    console.log("MongoDB connected");
  } catch (error) {
    // error is "unknown" in strict TS, so we narrow it first.
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("MongoDB connection failed:", message);
    // Stop the server so a broken database is impossible to miss.
    process.exit(1);
  }
};
