import mongoose from "mongoose";
import { countBatchesByCrop } from "../batch/batch.service.js";
import Crop, { type CropCategory } from "./crop.model.js";

// Public list: only active crops are shown to buyers.
// Inactive crops stay in the database (old batches still use them)
// but they cannot be used for new batches.
export const getActiveCrops = async () => {
  // Alphabetical order keeps the list and filter dropdown stable.
  return Crop.find({ isActive: true }).sort({ name: 1 });
};

// Admin list: every crop, active or inactive.
// Newest first, so a crop the admin just added appears on top.
export const getAllCrops = async () => {
  return Crop.find({}).sort({ createdAt: -1 });
};

// Shape of the data needed to create a crop.
export type CropInput = {
  name: string;
  category: CropCategory;
  image: string;
  season: string;
  description?: string;
};

// Fields an admin may change later - every field is optional.
export type CropUpdateInput = Partial<CropInput> & { isActive?: boolean };

// Create an Error that carries an HTTP status code,
// so the central error handler answers with the right status.
const httpError = (statusCode: number, message: string) => {
  const error = new Error(message) as Error & { statusCode?: number };
  error.statusCode = statusCode;
  return error;
};

// MongoDB error code 11000 = the unique "name" index rejected the write.
const throwDuplicateNameError = (error: unknown): never => {
  const mongoError = error as { code?: number };

  if (mongoError.code === 11000) {
    throw httpError(409, "A crop with this name already exists");
  }

  throw error; // anything else goes to the central error handler
};

// Create a new crop (admin only).
export const createCrop = async (data: CropInput) => {
  try {
    return await Crop.create(data);
  } catch (error) {
    throwDuplicateNameError(error);
  }
};

// Update one crop by id (admin only). Also used to activate/deactivate.
// Returns null when the id is invalid or the crop does not exist.
export const updateCrop = async (id: string, updates: CropUpdateInput) => {
  if (!mongoose.isValidObjectId(id)) return null;

  try {
    return await Crop.findByIdAndUpdate(
      id,
      { $set: updates },
      { returnDocument: "after", runValidators: true }
    );
  } catch (error) {
    throwDuplicateNameError(error);
  }
};

// Delete one crop by id (admin only).
// Returns null when the id is invalid or the crop does not exist.
export const deleteCrop = async (id: string) => {
  if (!mongoose.isValidObjectId(id)) return null;

  const crop = await Crop.findById(id);
  if (!crop) return null;

  // BR-07: a crop used by any batch can only be deactivated.
  const usedByBatches = await countBatchesByCrop(id);
  if (usedByBatches > 0) {
    throw httpError(409, "This crop is used by existing batches. Deactivate it instead.");
  }

  await crop.deleteOne();
  return crop;
};