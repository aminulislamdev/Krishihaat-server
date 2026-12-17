import Stripe from "stripe";
import { env } from "./env.js";

// One shared Stripe client, created on first use.
// It is lazy so the server can still boot while the Stripe
// keys are not configured yet.
let stripeClient: Stripe | null = null;

export const getStripe = (): Stripe => {
  if (!env.STRIPE_SECRET_KEY) {
    throw new Error("STRIPE_SECRET_KEY is missing in .env");
  }

  if (!stripeClient) {
    stripeClient = new Stripe(env.STRIPE_SECRET_KEY);
  }

  return stripeClient;
};
