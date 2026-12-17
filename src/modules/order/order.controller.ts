import type { NextFunction, Request, Response } from "express";
import { getMyOrderById, getMyOrders } from "./order.service.js";

// GET /api/orders/my - the logged-in buyer's own orders.
export const getMyOrdersHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const email = req.user?.email;
    if (!email) {
      res.status(401).json({ success: false, message: "Unauthorized" });
      return;
    }

    // Optional ?status= filter for the orders page.
    const status = typeof req.query.status === "string" ? req.query.status : undefined;

    const orders = await getMyOrders(email, status);

    res.status(200).json({ success: true, message: "Orders fetched", data: orders });
  } catch (error) {
    next(error);
  }
};

// GET /api/orders/:id - one own order (used by the payment success page).
export const getMyOrderHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const email = req.user?.email;
    if (!email) {
      res.status(401).json({ success: false, message: "Unauthorized" });
      return;
    }

    // Express 5 types params as string | string[], so we normalize it.
    const orderId = String(req.params.id);

    const order = await getMyOrderById(email, orderId);
    if (!order) {
      // Same 404 for "not found" and "not yours" -
      // that way nobody can guess other buyers' order ids.
      res.status(404).json({ success: false, message: "Order not found" });
      return;
    }

    res.status(200).json({ success: true, message: "Order fetched", data: order });
  } catch (error) {
    next(error);
  }
};
