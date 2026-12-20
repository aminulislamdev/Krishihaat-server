import type { NextFunction, Request, Response } from "express";
import { uploadImageToImgbb } from "./upload.service.js";

// Same limit as the upload field in the UI (5 MB).
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

// Accept a data URL ("data:image/png;base64,...") or raw base64.
// Returns the clean base64 text, or null when it is not a usable image.
const readBase64Image = (value: unknown): string | null => {
  if (typeof value !== "string") return null;

  const match = value.match(/^data:(image\/(?:png|jpe?g|webp|gif));base64,(.+)$/i);
  const base64 = (match ? match[2] : value).replace(/\s/g, "");

  if (!/^[A-Za-z0-9+/=]+$/.test(base64)) return null;

  const bytes = Buffer.from(base64, "base64").length;
  if (bytes === 0 || bytes > MAX_IMAGE_BYTES) return null;

  return base64;
};

// POST /api/uploads/image - any logged-in role can upload one image.
export const uploadImageHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const body = req.body as Record<string, unknown>;
    const base64 = readBase64Image(body.image);

    if (!base64) {
      res.status(400).json({
        success: false,
        message: "image must be a PNG, JPG, WebP or GIF under 5 MB",
      });
      return;
    }

    const url = await uploadImageToImgbb(base64);

    res.status(201).json({ success: true, message: "Image uploaded", data: { url } });
  } catch (error) {
    next(error);
  }
};
