import { Router } from "express";
import { verifyToken } from "../../middlewares/verifyToken.js";
import { uploadImageHandler } from "./upload.controller.js";

// Routes mounted at /api/uploads
export const uploadRoutes = Router();

// Any logged-in role may upload (profile photo, batch photo, crop photo).
uploadRoutes.post("/image", verifyToken, uploadImageHandler);
