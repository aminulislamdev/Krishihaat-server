import { Router } from "express";
import { verifyToken } from "../../middlewares/verifyToken.js";
import { verifyUser } from "../../middlewares/verifyUser.js";
import { createOrderHandler, getMyOrderHandler, getMyOrdersHandler } from "./order.controller.js";

// Routes mounted at /api/orders
export const orderRoutes = Router();

// Buyer: place a pre-order (also creates the Stripe Checkout session).
orderRoutes.post("/", verifyToken, verifyUser, createOrderHandler);

// "/my" must come BEFORE "/:id", otherwise Express
// would treat the word "my" as an order id.
orderRoutes.get("/my", verifyToken, verifyUser, getMyOrdersHandler);
orderRoutes.get("/:id", verifyToken, verifyUser, getMyOrderHandler);
