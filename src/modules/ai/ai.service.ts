import { GoogleGenAI } from "@google/genai";
import { env } from "../../config/env.js";
import { startOfDhakaDay } from "../../utils/harvestDate.js";
import { httpError } from "../../utils/httpError.js";
import Batch from "../batch/batch.model.js";
import Crop from "../crop/crop.model.js";

// One client for the whole server process.
// The SDK reads GEMINI_API_KEY from the environment - the key never leaves the server.
const ai = new GoogleGenAI({});

// The shared personality of the assistant.
const BASE_INSTRUCTION = `You are the friendly KrishiHaat harvest assistant.
KrishiHaat is a farm-to-home pre-order marketplace in Bangladesh where buyers reserve harvest batches directly from farmers.
- Answer in the same language the person writes in (English or Bangla).
- Stay on topics about crops, harvests, pre-orders, prices, districts and using KrishiHaat.
- Only mention batches and crops from the CONTEXT below. Never invent listings, prices, farmers or dates.
- If nothing in the context matches, say so honestly and suggest browsing all batches on the site.
- Keep answers short and practical: a few sentences or a small list.`;

// Only the fields the model needs, so the prompt stays small and cheap.
const loadMarketContext = async (): Promise<string> => {
  const [batches, crops] = await Promise.all([
    // Only batches a buyer could really order: open, in stock, not expired
    // in Asia/Dhaka and not soft-deleted.
    Batch.find({
      status: "open",
      availableKg: { $gt: 0 },
      isDeleted: { $ne: true },
      harvestDate: { $gte: startOfDhakaDay(new Date()) },
    })
      .select("cropName district pricePerKg availableKg minOrderKg harvestDate farmName")
      .sort({ harvestDate: 1 })
      .limit(40)
      .lean(),
    Crop.find({ isActive: true }).select("name category season").sort({ name: 1 }).lean(),
  ]);

  const batchLines = batches.map(
    (batch) =>
      `- ${batch.cropName} from ${batch.farmName}, ${batch.district}: ${batch.availableKg} kg available at ${batch.pricePerKg} per kg (min order ${batch.minOrderKg} kg), harvest ${new Date(batch.harvestDate).toISOString().slice(0, 10)}`
  );

  const cropLines = crops.map((crop) => `- ${crop.name} (${crop.category}, ${crop.season})`);

  return [
    `OPEN BATCHES:\n${batchLines.join("\n") || "(none right now)"}`,
    `ACTIVE CROPS:\n${cropLines.join("\n") || "(none right now)"}`,
  ].join("\n\n");
};

// Call Gemini once and turn every upstream problem into a friendly 502.
const generateText = async (contents: string, systemInstruction: string): Promise<string> => {
  if (!env.GEMINI_API_KEY) {
    throw httpError(502, "The AI assistant is not configured yet.");
  }

  try {
    const response = await ai.models.generateContent({
      model: env.GEMINI_API_MODEL,
      contents,
      config: { systemInstruction },
    });

    const reply = response.text?.trim();
    if (!reply) throw new Error("Gemini returned an empty reply");
    return reply;
  } catch (error) {
    // Keep the real reason in the server log, but never send it to the client:
    // upstream errors can mention the key or quota details.
    console.error("Gemini request failed:", error instanceof Error ? error.message : error);
    throw httpError(502, "The AI assistant is unavailable right now. Please try again.");
  }
};

// POST /api/ai/harvest-assistant - a buyer asks about real harvests.
export const harvestAssistant = async (message: string): Promise<string> => {
  const context = await loadMarketContext();
  const contents = `CONTEXT (real data from the marketplace):\n${context}\n\nBUYER QUESTION:\n${message}`;

  return generateText(contents, BASE_INSTRUCTION);
};

// POST /api/ai/batch-description - an operator asks for a draft description.
export const suggestBatchDescription = async (input: {
  cropName: string;
  district: string;
  quality?: string;
}): Promise<string> => {
  const contents = [
    `Crop: ${input.cropName}`,
    `District: ${input.district}`,
    input.quality ? `Quality: ${input.quality}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const instruction = `You write short, honest descriptions for KrishiHaat harvest batches that farmers publish for pre-orders.
- Write 2 to 3 sentences in plain English.
- Mention the crop, the district and the quality.
- Never invent prices, certifications, dates or awards.
- No emojis and no markdown headings.`;

  return generateText(contents, instruction);
};
