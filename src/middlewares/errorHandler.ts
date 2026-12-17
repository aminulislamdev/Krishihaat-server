import type { NextFunction, Request, Response } from "express";

// Errors can carry an HTTP status code (e.g. set by a service).
type HttpError = Error & { statusCode?: number };

// Central error handler. Every "next(error)" in the app ends up here,
// so all errors have one consistent JSON shape and status code.
// Express recognises this as an error handler because it has 4 arguments.
export const errorHandler = (
  err: HttpError,
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  const statusCode = err.statusCode ?? 500;
  const message = err.message || "Internal Server Error";

  console.error(`[${req.method} ${req.originalUrl}] ${statusCode}: ${message}`);

  res.status(statusCode).json({ success: false, message });
};
