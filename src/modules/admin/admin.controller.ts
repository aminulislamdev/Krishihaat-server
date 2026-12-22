import type { NextFunction, Request, Response } from "express";
import { parseEnum, parsePagination } from "../../utils/query.js";
import { ORDER_STATUSES } from "../order/order.model.js";
import {
  getAdminOrderById,
  getAdminOrders,
  getAdminStats,
} from "./admin.service.js";

// GET /api/admin/stats - platform overview numbers + chart data.
export const getAdminStatsHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const stats = await getAdminStats();

    res.status(200).json({ success: true, message: "Stats fetched", data: stats });
  } catch (error) {
    next(error);
  }
};

// GET /api/admin/orders - every order, with search, filters and paging.
export const getAdminOrdersHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const q = req.query;
    const search = typeof q.search === "string" ? q.search : undefined;
    const from = typeof q.from === "string" ? q.from : undefined;
    const to = typeof q.to === "string" ? q.to : undefined;

    // Only values the order model knows are accepted (400 otherwise).
    const status = parseEnum(q.status, ORDER_STATUSES, "status");

    // A bad date would otherwise reach Mongo as Invalid Date.
    if (from && Number.isNaN(new Date(from).getTime())) {
      res.status(400).json({ success: false, message: "from must be a valid date" });
      return;
    }
    if (to && Number.isNaN(new Date(to).getTime())) {
      res.status(400).json({ success: false, message: "to must be a valid date" });
      return;
    }

    // Invalid values are rejected; limit defaults to 10 and is capped at 50.
    const { page, limit } = parsePagination(q, { limit: 10 });

    const result = await getAdminOrders({ search, status, from, to, page, limit });

    res.status(200).json({ success: true, message: "Orders fetched", data: result });
  } catch (error) {
    next(error);
  }
};

// GET /api/admin/orders/:id - one order with its full details.
export const getAdminOrderHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const order = await getAdminOrderById(String(req.params.id));

    if (!order) {
      res.status(404).json({ success: false, message: "Order not found" });
      return;
    }

    res.status(200).json({ success: true, message: "Order fetched", data: order });
  } catch (error) {
    next(error);
  }
};
