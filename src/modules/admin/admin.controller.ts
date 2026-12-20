import type { NextFunction, Request, Response } from "express";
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

const isOrderStatus = (value: string): value is (typeof ORDER_STATUSES)[number] =>
  ORDER_STATUSES.some((allowed) => allowed === value);

// GET /api/admin/orders - every order, with search, filters and paging.
export const getAdminOrdersHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const q = req.query;
    const search = typeof q.search === "string" ? q.search : undefined;
    const status = typeof q.status === "string" ? q.status : undefined;
    const from = typeof q.from === "string" ? q.from : undefined;
    const to = typeof q.to === "string" ? q.to : undefined;

    // Only values the order model knows are accepted.
    if (status && !isOrderStatus(status)) {
      res.status(400).json({
        success: false,
        message: `status must be one of: ${ORDER_STATUSES.join(", ")}`,
      });
      return;
    }

    // A bad date would otherwise reach Mongo as Invalid Date.
    if (from && Number.isNaN(new Date(from).getTime())) {
      res.status(400).json({ success: false, message: "from must be a valid date" });
      return;
    }
    if (to && Number.isNaN(new Date(to).getTime())) {
      res.status(400).json({ success: false, message: "to must be a valid date" });
      return;
    }

    // page starts at 1, limit defaults to 10 and is capped at 50.
    const page = Math.max(1, Number(q.page) || 1);
    const limit = Math.min(50, Number(q.limit) || 10);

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
