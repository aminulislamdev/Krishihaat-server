import dotenv from "dotenv";

// Load the .env file into process.env as soon as this file is imported.
// quiet: true hides dotenv's banner so our own logs stay clean.
dotenv.config({ quiet: true });

// The typed shape of our environment config.
type Env = {
  PORT: number;
  MONGODB_URI: string;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  JWT_SECRET: string;
  CLIENT_URL: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_CURRENCY: string;
  GEMINI_API_KEY?: string;
  GEMINI_API_MODEL: string;
  IMGBB_API_KEY?: string;
};

// These are the env vars the foundation really needs to boot.
// Stripe and Gemini keys are only required later, when their
// modules (payment / ai) are actually used.
const REQUIRED_ENV_VARS = [
  "PORT",
  "MONGODB_URI",
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_URL",
  "JWT_SECRET",
  "CLIENT_URL",
] as const;

// Check the .env early so a missing value shows a friendly message
// instead of a confusing crash somewhere deep in the code.
export const checkEnv = (): void => {
  const missing = REQUIRED_ENV_VARS.filter((name) => !process.env[name]);

  if (missing.length > 0) {
    console.error("Missing required environment variables:");
    missing.forEach((name) => console.error(`  - ${name}`));
    console.error("Add them to API/.env and restart the server.");
    process.exit(1);
  }
};

// checkEnv() runs before the server starts, so these values are
// guaranteed to exist - that is why the casts are safe.
export const env: Env = {
  PORT: Number(process.env.PORT || 5000),
  MONGODB_URI: process.env.MONGODB_URI as string,
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET as string,
  BETTER_AUTH_URL: process.env.BETTER_AUTH_URL as string,
  JWT_SECRET: process.env.JWT_SECRET as string,
  // Trim a trailing slash: browser origins and Stripe URLs have none,
  // and a mismatch would silently break CORS or the checkout redirect.
  CLIENT_URL: (process.env.CLIENT_URL ?? "").replace(/\/$/, ""),
  STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
  STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
  STRIPE_CURRENCY: process.env.STRIPE_CURRENCY?.toLowerCase() || "bdt",
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  // Configurable per environment. The fallback is a current flash model
  // documented by the installed @google/genai SDK.
  GEMINI_API_MODEL: process.env.GEMINI_API_MODEL || "gemini-3.8-flash",
  // Server-only: the browser uploads to our API, never to ImgBB directly.
  IMGBB_API_KEY: process.env.IMGBB_API_KEY,
};
