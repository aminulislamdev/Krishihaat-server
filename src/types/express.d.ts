import "express";

// Teach TypeScript about the user object our verifyToken middleware
// adds to every request. It is optional because public routes
// do not have it.
declare global {
  namespace Express {
    interface Request {
      user?: { email: string };
    }
  }
}
