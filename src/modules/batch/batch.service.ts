import Batch from "./batch.model.js";

// Count the batches that use one crop.
// The crop delete guard (BR-07) needs this: a crop that is used
// by any batch can never be deleted, only deactivated.
export const countBatchesByCrop = async (cropId: string) => {
  return Batch.countDocuments({ cropId });
};
