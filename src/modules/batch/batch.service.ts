import Batch from "./batch.model.js";

// Count the batches that use one crop.
// The crop delete guard (BR-07) needs this: a crop that is used
// by any batch can never be deleted, only deactivated.
export const countBatchesByCrop = async (cropId: string) => {
  return Batch.countDocuments({ cropId });
};

// The filters the public list accepts.
export type BatchQuery = {
  search?: string;
  category?: string;
  district?: string;
  sort?: string;
  page?: number;
  limit?: number;
};

// Escape regex characters, so search text like "(" can never
// break the query or inject a pattern.
const escapeRegex = (text: string) => {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

// Sort options the client may ask for (a whitelist - raw input is never
// passed to sort()). Field value 1 = ascending, -1 = descending.
const SORT_OPTIONS: Record<string, Record<string, 1 | -1>> = {
  "price-asc": { pricePerKg: 1 },
  "price-desc": { pricePerKg: -1 },
  "harvest-soonest": { harvestDate: 1 },
};

// Public list of open batches with search, filter, sort and pagination.
export const getBatches = async (query: BatchQuery) => {
  const { search, category, district, sort, page = 1, limit = 9 } = query;

  // Buyers only see batches that are still open.
  const filter: Record<string, unknown> = { status: "open" };

  if (search && search.trim()) {
    const safeSearch = escapeRegex(search.trim());

    // Search matches the batch title OR the crop name, case-insensitive.
    filter.$or = [
      { title: { $regex: safeSearch, $options: "i" } },
      { cropName: { $regex: safeSearch, $options: "i" } },
    ];
  }

  if (category) filter.category = category;
  if (district) filter.district = district;

  const sortBy = SORT_OPTIONS[sort ?? ""] ?? SORT_OPTIONS["harvest-soonest"];

  // Count and page are independent, so they run in parallel.
  const [batches, total] = await Promise.all([
    Batch.find(filter)
      .sort(sortBy)
      .skip((page - 1) * limit)
      .limit(limit),
    Batch.countDocuments(filter),
  ]);

  return { batches, total, page, totalPages: Math.ceil(total / limit) };
};
