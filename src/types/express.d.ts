import "express";

// Teach TypeScript about the user object our verifyToken middleware
// adds to every request. It is optional because public routes
// do not have it.
declare global {
  namespace Express {
    interface Request {
      user?: {
        email: string;
        // Set by middlewares that already loaded the user (e.g. the
        // operator-or-admin guard). Never taken from the client.
        role?: string;
      };
    }
  }
}
