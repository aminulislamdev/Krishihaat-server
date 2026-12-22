import type { NextFunction, Request, Response } from "express";

// The usual helmet defaults, written out for a JSON-only API.
// This server never renders application HTML, so a strict CSP is safe.
export const securityHeaders = (req: Request, res: Response, next: NextFunction): void => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
  );

  // HSTS is only meaningful over HTTPS. Vercel terminates TLS and forwards the
  // protocol in x-forwarded-proto; on plain http (local development) it is skipped.
  const forwardedProto = req.headers["x-forwarded-proto"];
  if (req.secure || forwardedProto === "https") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }

  next();
};
