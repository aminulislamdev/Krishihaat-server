import type { NextFunction, Request, Response } from "express";
import { harvestAssistant, suggestBatchDescription } from "./ai.service.js";

// The model only needs a question, not an essay; this keeps prompts cheap.
const MAX_MESSAGE_LENGTH = 1000;

// POST /api/ai/harvest-assistant - buyer asks the assistant a question.
export const harvestAssistantHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const body = req.body as Record<string, unknown>;
    const message = typeof body.message === "string" ? body.message.trim() : "";

    if (!message) {
      res.status(400).json({ success: false, message: "message is required" });
      return;
    }

    if (message.length > MAX_MESSAGE_LENGTH) {
      res.status(400).json({
        success: false,
        message: `message must be ${MAX_MESSAGE_LENGTH} characters or fewer`,
      });
      return;
    }

    const reply = await harvestAssistant(message);

    res.status(200).json({ success: true, message: "AI reply generated", data: { reply } });
  } catch (error) {
    next(error);
  }
};

// POST /api/ai/batch-description - operator asks for a draft description.
export const batchDescriptionHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const body = req.body as Record<string, unknown>;
    const cropName = typeof body.cropName === "string" ? body.cropName.trim() : "";
    const district = typeof body.district === "string" ? body.district.trim() : "";
    const quality = typeof body.quality === "string" ? body.quality.trim() : undefined;

    if (!cropName || !district) {
      res.status(400).json({ success: false, message: "cropName and district are required" });
      return;
    }

    const reply = await suggestBatchDescription({ cropName, district, quality });

    res.status(200).json({ success: true, message: "Description suggested", data: { reply } });
  } catch (error) {
    next(error);
  }
};
