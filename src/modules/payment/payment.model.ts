import mongoose from "mongoose";

// A payment record is created by the SSLCommerz flow:
// one row for every attempt (a failed try, then a valid one, ...).
export const PAYMENT_RECORD_STATUSES = ["VALID", "FAILED", "CANCELLED"] as const;

const paymentSchema = new mongoose.Schema({
  // The order this transaction belongs to.
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true },
  batchId: { type: mongoose.Schema.Types.ObjectId, ref: "Batch", required: true },

  // Same tranId as the order - it links both collections.
  tranId: { type: String, required: true },

  // SSLCommerz validation id (only exists for valid payments).
  valId: { type: String },

  amount: { type: Number, required: true },
  currency: { type: String, default: "BDT" },

  status: { type: String, enum: PAYMENT_RECORD_STATUSES, required: true },

  // Payment method returned by SSLCommerz (e.g. bKash, VISA).
  cardType: { type: String },

  // Copied values for history and analytics.
  buyerEmail: { type: String, required: true },
  operatorEmail: { type: String, required: true },
  cropName: { type: String, required: true },

  createdAt: { type: Date, default: Date.now },
});

// Indexes for the queries the app actually runs.
paymentSchema.index({ tranId: 1 });
paymentSchema.index({ orderId: 1 });
paymentSchema.index({ status: 1 });
paymentSchema.index({ operatorEmail: 1 });
paymentSchema.index({ buyerEmail: 1 });

const Payment = mongoose.model("Payment", paymentSchema);

export default Payment;
