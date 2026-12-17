import type { NextFunction, Request, Response } from "express";
import { verifyToken as verifyJwtToken } from "../utils/jwt.js";

// Runs before every protected route.
// It checks the "Authorization: Bearer <token>" header.
export const verifyToken = (req: Request, res: Response, next: NextFunction): void => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ success: false, message: "Unauthorized: token missing" });
    return;
  }

  const token = authHeader.split(" ")[1];

  try {
    const decoded = verifyJwtToken(token);

    // Only identity goes on req.user. The role is read from the
    // database in the next middleware because a role can change.
    req.user = { email: decoded.email };
    next();
  } catch {
    res.status(401).json({ success: false, message: "Unauthorized: invalid or expired token" });
  }
};
