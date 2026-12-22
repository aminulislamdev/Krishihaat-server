// Stripe/driver errors are plain objects with these fields, so they are
// checked by shape instead of importing runtime error classes.

type StripeLikeError = { type?: string; code?: string; statusCode?: number };

// Stripe answers 404 / resource_missing for an unknown Checkout Session id.
// That is a missing resource, not a server failure.
export const isMissingCheckoutSession = (error: unknown): boolean => {
  const stripeError = error as StripeLikeError;

  return (
    stripeError?.code === "resource_missing" ||
    (stripeError?.type === "StripeInvalidRequestError" && stripeError?.statusCode === 404)
  );
};

// A standalone MongoDB answers code 20 when a transaction starts.
export const isTransactionUnsupported = (error: unknown): boolean => {
  const dbError = error as { code?: number; message?: string };

  return (
    dbError?.code === 20 ||
    /Transaction numbers are only allowed on a replica set member or mongos/i.test(
      dbError?.message ?? ""
    )
  );
};
