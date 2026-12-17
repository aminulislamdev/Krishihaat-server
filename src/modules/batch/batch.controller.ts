import type { NextFunction, Request, Response } from "express";
import { getBatches } from "./batch.service.js";

// GET /api/batches - public list of open batches.
// Search, filter, sort and paging all happen on the server
// (Challenges 1 and 3), never with .filter() on the client.
export const getBatchesHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    // req.query values can be string or string[],
    // so we only use them when they are plain strings.
    const text = (value: unknown) => (typeof value === "string" ? value : undefined);

    // page starts at 1, limit defaults to 9 and is capped at 50
    // so one request can never load the whole collection.
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Number(req.query.limit) || 9);

    const result = await getBatches({
      search: text(req.query.search),
      category: text(req.query.category),
      district: text(req.query.district),
      sort: text(req.query.sort),
      page,
      limit,
    });

    res.status(200).json({ success: true, message: "Batches fetched", data: result });
  } catch (error) {
    next(error);
  }
};
