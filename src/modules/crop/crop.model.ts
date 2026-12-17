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

// A category from the list above, e.g. "Fruit".
export type CropCategory = (typeof CROP_CATEGORIES)[number];

// Type guard: checks the value at runtime AND tells TypeScript
// it is a valid category afterwards.
export const isCropCategory = (value: string): value is CropCategory => {
  return CROP_CATEGORIES.some((allowed) => allowed === value);
};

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
