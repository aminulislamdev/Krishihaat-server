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

// Create a new crop (admin only).
export const createCrop = async (data: CropInput) => {
  try {
    return await Crop.create(data);
  } catch (error) {
    // MongoDB error code 11000 = the unique "name" index rejected it.
    const mongoError = error as { code?: number };
    if (mongoError.code === 11000) {
      const conflict = new Error("A crop with this name already exists") as Error & {
        statusCode?: number;
      };
      conflict.statusCode = 409;
      throw conflict;
    }

    throw error; // anything else goes to the central error handler
  }
};