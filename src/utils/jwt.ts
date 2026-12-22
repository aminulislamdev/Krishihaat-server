import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

// What we put inside our tokens.
// Keep it small - only identity data.
export type JwtPayload = {
  email: string;
};

// Check a token and return its payload.
// This throws when the token is invalid or expired,
// so the middleware calling it wraps it in try/catch.
export const verifyToken = (token: string): JwtPayload => {
  return jwt.verify(token, env.JWT_SECRET) as JwtPayload;
};
