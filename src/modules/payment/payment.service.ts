import Payment from "./payment.model.js";

// Get the payment history of one buyer, newest first.
// The email comes from the token, so it is always their own history.
export const getMyPayments = async (buyerEmail: string, status?: string) => {
  const filter: Record<string, unknown> = { buyerEmail };

  if (status) {
    filter.status = status;
  }

  return Payment.find(filter).sort({ createdAt: -1 });
};
