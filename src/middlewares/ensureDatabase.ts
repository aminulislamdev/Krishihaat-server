import type { NextFunction, Request, Response } from "express";
import { connectDB } from "../config/db.js";

// Runs before every database-backed route.
// On a serverless cold start nothing has connected yet, so this makes sure
// a connection exists before a query can run. connectDB() is a no-op when
// the process is already connected.
export const ensureDatabase = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await connectDB();
    next();
  } catch {
    // Never send the reason to the client: it can mention hosts or users.
    res.status(503).json({
      success: false,
      message: "Database unavailable. Please try again shortly.",
    });
  }
};
