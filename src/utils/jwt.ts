import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

// What we put inside our tokens.
// Keep it small - only identity data.
export type JwtPayload = {
  email: string;
};

// Create a signed token we can send to the client after login.
export const signToken = (payload: JwtPayload): string => {
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: "7d" });
};

// Check a token and return its payload.
// This throws when the token is invalid or expired,
// so the middleware calling it wraps it in try/catch.
export const verifyToken = (token: string): JwtPayload => {
  return jwt.verify(token, env.JWT_SECRET) as JwtPayload;
};
