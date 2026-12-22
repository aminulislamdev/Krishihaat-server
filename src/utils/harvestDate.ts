// Harvest dates are calendar days in Bangladesh, not UTC instants:
// an order is allowed before and during the harvest day and rejected from
// the next day on. Asia/Dhaka is UTC+6 with no DST, and Intl gives the
// calendar date in that zone.
const DHAKA_TIME_ZONE = "Asia/Dhaka";

// Asia/Dhaka is UTC+6 all year (no DST).
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

const dhakaDateFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: DHAKA_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

// "YYYY-MM-DD" of the instant in Dhaka. Lexicographic order = date order.
export const dhakaDateKey = (date: Date): string => {
  const parts = dhakaDateFormatter.formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";

  return `${value("year")}-${value("month")}-${value("day")}`;
};

// True only after the harvest day has ended in Dhaka.
// Missing or unreadable legacy dates stay usable, as before.
export const isHarvestExpired = (
  harvestDate: Date | null | undefined,
  now: Date = new Date()
): boolean => {
  if (!harvestDate || Number.isNaN(harvestDate.getTime())) return false;

  return dhakaDateKey(now) > dhakaDateKey(harvestDate);
};

// First instant of the Dhaka day containing `date`, used as the MongoDB
// cutoff for active listings (harvestDate >= startOfDhakaDay(now)).
export const startOfDhakaDay = (date: Date): Date => {
  const [year, month, day] = dhakaDateKey(date).split("-").map(Number);

  // Dhaka midnight is six hours before UTC midnight of that date.
  return new Date(Date.UTC(year, month - 1, day) - DHAKA_OFFSET_MS);
};
