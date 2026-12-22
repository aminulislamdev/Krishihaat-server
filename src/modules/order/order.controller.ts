import type { NextFunction, Request, Response } from "express";
import { parseEnum, parsePagination } from "../../utils/query.js";
import { createCheckoutSession } from "../payment/payment.service.js";
import { ORDER_STATUSES } from "./order.model.js";
import { createOrder, getMyOrderById, getMyOrders } from "./order.service.js";

// POST /api/orders - the logged-in buyer places a pre-order
// and gets the Stripe Checkout URL to pay.
export const createOrderHandler = async (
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

    const body = req.body as Record<string, unknown>;

    // Read text fields safely: only plain strings, trimmed.
    const batchId = typeof body.batchId === "string" ? body.batchId : "";
    const buyerPhone = typeof body.buyerPhone === "string" ? body.buyerPhone.trim() : "";
    const deliveryDistrict =
      typeof body.deliveryDistrict === "string" ? body.deliveryDistrict.trim() : "";
    const deliveryAddress =
      typeof body.deliveryAddress === "string" ? body.deliveryAddress.trim() : "";

    if (!batchId || !buyerPhone || !deliveryDistrict || !deliveryAddress) {
      res.status(400).json({
        success: false,
        message: "batchId, buyerPhone, deliveryDistrict and deliveryAddress are required",
      });
      return;
    }

    // Must be a whole number - the exact range is checked again in the service.
    const quantityKg = Number(body.quantityKg);
    if (!Number.isInteger(quantityKg) || quantityKg <= 0) {
      res.status(400).json({ success: false, message: "quantityKg must be a whole number" });
      return;
    }

    // The service re-checks the batch and calculates the total.
    const order = await createOrder(
      { batchId, quantityKg, buyerPhone, deliveryDistrict, deliveryAddress },
      email
    );

    // Start the Stripe payment for this order right away.
    const session = await createCheckoutSession(String(order._id), email);

    res.status(201).json({
      success: true,
      message: "Order created",
      data: {
        orderId: order._id,
        tranId: order.tranId,
        checkoutUrl: session?.url,
        sessionId: session?.id,
      },
    });
  } catch (error) {
    next(error);
  }
};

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

    // Optional ?status= filter for the orders page, validated against the enum.
    const status = parseEnum(req.query.status, ORDER_STATUSES, "status");
    const { page, limit } = parsePagination(req.query, { limit: 10 });

    const result = await getMyOrders(email, status, page, limit);

    res.status(200).json({ success: true, message: "Orders fetched", data: result });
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
