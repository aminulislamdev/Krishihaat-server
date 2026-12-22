import type { NextFunction, Request, Response } from "express";

type RateLimitOptions = {
  // Identifies the bucket in the key and in the headers ("ai", "payments", ...).
  name: string;
  windowMs: number;
  max: number;
  message?: string;
};

type Bucket = { count: number; resetAt: number };

// In-memory fixed-window limiter - no extra dependency.
// LIMITATION: on serverless/multi-instance hosts (Vercel) each instance has its
// own memory, so the limit is per instance, not global. A shared store
// (Redis/Upstash) is required for strict global limits; see the deployment notes.
export const rateLimit = ({ name, windowMs, max, message }: RateLimitOptions) => {
  const buckets = new Map<string, Bucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();

    // Keep the map bounded: drop expired buckets once it grows.
    if (buckets.size > 1000) {
      for (const [key, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(key);
      }
    }

    // With `trust proxy` set, req.ip is the client address from the proxy.
    const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";
    const key = `${name}:${ip}`;

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;

    const resetSeconds = Math.max(0, Math.ceil((bucket.resetAt - now) / 1000));
    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader("RateLimit-Remaining", String(Math.max(0, max - bucket.count)));
    res.setHeader("RateLimit-Reset", String(resetSeconds));

    if (bucket.count > max) {
      res.setHeader("Retry-After", String(resetSeconds));
      res.status(429).json({
        success: false,
        message: message ?? "Too many requests. Please try again later.",
      });
      return;
    }

    next();
  };
};
