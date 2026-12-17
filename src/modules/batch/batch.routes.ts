import { Router } from "express";
import { getBatchesHandler } from "./batch.controller.js";

// Routes mounted at /api/batches
export const batchRoutes = Router();

// Public: anyone can browse open harvest batches.
// Query: ?search= &category= &district= &sort= &page= &limit=
batchRoutes.get("/", getBatchesHandler);
