import { Router } from "express";
import { verifyToken } from "../../middlewares/verifyToken.js";
import { verifyUser } from "../../middlewares/verifyUser.js";
import { verifyOperator } from "../../middlewares/verifyOperator.js";
import { batchDescriptionHandler, harvestAssistantHandler } from "./ai.controller.js";

// Routes mounted at /api/ai
export const aiRoutes = Router();

// Buyers chat with the assistant (docs: verifyToken + verifyUser).
aiRoutes.post("/harvest-assistant", verifyToken, verifyUser, harvestAssistantHandler);

// Operators can ask for help writing a batch description.
aiRoutes.post("/batch-description", verifyToken, verifyOperator, batchDescriptionHandler);
