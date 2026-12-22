import mongoose from "mongoose";

// Every value the status fields are allowed to have.
// Keeping them in one place avoids typos in the schema.
export const ORDER_STATUSES = [
  "pending",
  "confirmed",
  "dispatched",
  "delivered",
  "failed",
  "cancelled",
] as const;

export const PAYMENT_STATUSES = ["unpaid", "paid", "refund_pending"] as const;

const orderSchema = new mongoose.Schema({
  // Reference to the batch this order belongs to.
  batchId: { type: mongoose.Schema.Types.ObjectId, ref: "Batch", required: true },

  // Copied from the batch at order time, so the order keeps
  // its history even if the batch changes later.
  batchTitle: { type: String, required: true },
  cropName: { type: String, required: true },
  image: { type: String, required: true },
  harvestDate: { type: Date, required: true },
  operatorEmail: { type: String, required: true },
  farmName: { type: String, required: true },

  // From the logged-in user and the order form.
  buyerName: { type: String, required: true },
  buyerEmail: { type: String, required: true },
  buyerPhone: { type: String, required: true },
  deliveryAddress: { type: String, required: true },
  deliveryDistrict: { type: String, required: true },

  // Numbers copied from the batch + the server-calculated total.
  quantityKg: { type: Number, required: true },
  pricePerKg: { type: Number, required: true },
  deliveryCharge: { type: Number, required: true },
  totalAmount: { type: Number, required: true },

  status: { type: String, enum: ORDER_STATUSES, default: "pending" },
  paymentStatus: { type: String, enum: PAYMENT_STATUSES, default: "unpaid" },

  // Where the stock reservation of this order stands:
  // none (not reserved), reserved (kg held), consumed (payment confirmed,
  // kg kept), released (kg returned to the batch).
  inventoryStatus: {
    type: String,
    enum: ["none", "reserved", "consumed", "released"],
    default: "none",
  },

  // Unique id that links this order to its payment attempts.
  tranId: { type: String, required: true, unique: true },

  // The current Stripe Checkout session of this order. A retry reuses it
  // while it is still open, so one order never has two active Checkout pages.
  checkoutSessionId: { type: String },

  createdAt: { type: Date, default: Date.now },
});

// Indexes for the queries the app actually runs.
orderSchema.index({ buyerEmail: 1, createdAt: -1 }); // "my orders" list
orderSchema.index({ batchId: 1 }); // buyer list of one batch
orderSchema.index({ status: 1 });

const Order = mongoose.model("Order", orderSchema);

export default Order;
