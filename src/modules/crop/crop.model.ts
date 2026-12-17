import mongoose from "mongoose";

// The six categories a crop can belong to.
export const CROP_CATEGORIES = [
  "Fruit",
  "Vegetable",
  "Rice & Grain",
  "Fish",
  "Honey & Dairy",
  "Spice",
] as const;

const cropSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true },
  category: { type: String, enum: CROP_CATEGORIES, required: true },
  image: { type: String, required: true },
  season: { type: String, required: true },
  description: { type: String },

  // Inactive crops are hidden from buyers
  // and cannot be used for new batches.
  isActive: { type: Boolean, default: true },

  createdAt: { type: Date, default: Date.now },
});

// Indexes for the queries the app actually runs.
cropSchema.index({ category: 1 });
cropSchema.index({ isActive: 1 });

const Crop = mongoose.model("Crop", cropSchema);

export default Crop;
