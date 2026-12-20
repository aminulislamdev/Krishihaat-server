import { env } from "../../config/env.js";
import { httpError } from "../../utils/httpError.js";

// Only the fields we use from the ImgBB response.
type ImgbbResponse = {
  success?: boolean;
  data?: { url?: string };
  error?: { code?: number; message?: string };
};

// Upload one base64 image with the server-side key.
// The browser never sees the key or talks to ImgBB itself.
export const uploadImageToImgbb = async (base64: string): Promise<string> => {
  if (!env.IMGBB_API_KEY) {
    throw httpError(502, "Image uploads are not configured yet.");
  }

  // ImgBB accepts multipart form data with one "image" field.
  const form = new FormData();
  form.append("image", base64);

  const response = await fetch(`https://api.imgbb.com/1/upload?key=${env.IMGBB_API_KEY}`, {
    method: "POST",
    body: form,
  });

  const body = (await response.json().catch(() => null)) as ImgbbResponse | null;

  if (!response.ok || !body?.success || !body.data?.url) {
    // Keep the real reason in the server log. Never send it to the client:
    // it can mention the key or the account behind it.
    console.error(
      "ImgBB upload failed:",
      response.status,
      "code",
      body?.error?.code ?? "-",
      body?.error?.message ?? "-"
    );
    throw httpError(502, "The image could not be uploaded. Paste an image URL instead.");
  }

  return body.data.url;
};
