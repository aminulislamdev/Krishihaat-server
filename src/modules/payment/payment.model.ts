import mongoose from "mongoose";

// A payment record is created by the Stripe flow:
// one row for every attempt (a failed try, then a valid one, ...).
export const PAYMENT_RECORD_STATUSES = ["VALID", "FAILED", "CANCELLED"] as const;

const paymentSchema = new mongoose.Schema({
  // The order this transaction belongs to.
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true },
  batchId: { type: mongoose.Schema.Types.ObjectId, ref: "Batch", required: true },

  // Same tranId as the order - it links both collections.
  tranId: { type: String, required: true },

  // Stripe PaymentIntent id (only exists for valid payments).
  paymentIntentId: { type: String },

  amount: { type: Number, required: true },
  currency: { type: String, required: true },

  status: { type: String, enum: PAYMENT_RECORD_STATUSES, required: true },

  // Payment method returned by Stripe (e.g. card).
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
// One record per order and status. A webhook retry (or the success page
// racing the webhook) can therefore never write a second VALID row.
paymentSchema.index({ orderId: 1, status: 1 }, { unique: true });
paymentSchema.index({ status: 1 });
paymentSchema.index({ operatorEmail: 1 });
paymentSchema.index({ buyerEmail: 1 });

const Payment = mongoose.model("Payment", paymentSchema);

export default Payment;
