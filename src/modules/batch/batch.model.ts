import mongoose from "mongoose";

// Every status a harvest batch can have.
export const BATCH_STATUSES = ["open", "dispatched", "delivered", "cancelled"] as const;

const batchSchema = new mongoose.Schema({
  // Reference to the crop this harvest belongs to.
  cropId: { type: mongoose.Schema.Types.ObjectId, ref: "Crop", required: true },

  // Copied from the crop when the batch is created.
  cropName: { type: String, required: true },
  category: { type: String, required: true },

  title: { type: String, required: true },
  description: { type: String, required: true },
  image: { type: String, required: true },
  district: { type: String, required: true },

  // Orders close on this date.
  harvestDate: { type: Date, required: true },

  totalKg: { type: Number, required: true },
  // Starts equal to totalKg and goes down after each valid payment.
  availableKg: { type: Number, required: true },
  // Idempotency ledger of the payment flow: an order id is pushed in the
  // SAME atomic update that subtracts its kg, so a retried webhook can never
  // decrement twice. Hidden from every API response.
  stockDeductedOrderIds: {
    type: [mongoose.Schema.Types.ObjectId],
    default: [],
    select: false,
  },
  pricePerKg: { type: Number, required: true },
  minOrderKg: { type: Number, required: true },
  deliveryCharge: { type: Number, required: true },

  status: { type: String, enum: BATCH_STATUSES, default: "open" },

  // Copied from the logged-in operator.
  operatorName: { type: String, required: true },
  operatorEmail: { type: String, required: true },
  farmName: { type: String, required: true },

  createdAt: { type: Date, default: Date.now },
});

// Indexes for the queries the app actually runs.
batchSchema.index({ status: 1, harvestDate: 1 }); // public list
batchSchema.index({ cropId: 1 }); // crop delete guard (BR-07)
batchSchema.index({ operatorEmail: 1 }); // operator dashboard
batchSchema.index({ district: 1 });
batchSchema.index({ pricePerKg: 1 }); // sorting

const Batch = mongoose.model("Batch", batchSchema);

export default Batch;
