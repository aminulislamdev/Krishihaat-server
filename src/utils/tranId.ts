// Unique transaction id for an order.
// Time + a random part keeps it unique without any extra package.
export const generateTranId = () => {
  const random = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `KH-${Date.now()}-${random}`;
};
