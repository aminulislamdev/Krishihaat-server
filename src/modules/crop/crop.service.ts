import Crop from "./crop.model.js";

// Public list: only active crops are shown to buyers.
// Inactive crops stay in the database (old batches still use them)
// but they cannot be used for new batches.
export const getActiveCrops = async () => {
  // Alphabetical order keeps the list and filter dropdown stable.
  return Crop.find({ isActive: true }).sort({ name: 1 });
};
