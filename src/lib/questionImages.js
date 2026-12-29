import { supabase } from "./supabaseClient";

// ============================================================================
// QUESTION IMAGES — graphs, charts and figures attached to a question.
//
// The picked file is first shrunk in the browser. It then goes to the public
// Supabase Storage bucket below, and the question keeps only its URL. If that
// bucket isn't set up (or refuses the upload), the shrunk image is kept inside
// the question itself as a data: URL, so the feature works without any setup.
// ============================================================================
const BUCKET = "question-images";
const MAX_SIDE = 1200; // px
const MAX_EMBEDDED_BYTES = 120 * 1024;
const MAX_FILE_BYTES = 15 * 1024 * 1024;

// Only what an <img> can safely show: a web link or an embedded raster image.
export function isValidImageSrc(src) {
  return typeof src === "string" && /^(https:\/\/\S+|data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+)$/.test(src.trim());
}

function readImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("This file could not be opened as an image. Use PNG, JPG or WebP."));
    };
    img.src = url;
  });
}

function render(img, maxSide, quality) {
  const width = img.naturalWidth || 800;
  const height = img.naturalHeight || 600;
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  // White behind transparent PNGs, so dark graph lines stay readable.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const toBlob = (type) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  // Browsers that can't write WebP hand back a PNG instead; use JPEG there.
  return toBlob("image/webp").then((b) => (b && b.type === "image/webp" ? b : toBlob("image/jpeg")));
}

function toDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Could not read the image."));
    reader.readAsDataURL(blob);
  });
}

// Returns the string to store as question.image.
export async function prepareQuestionImage(file) {
  if (!file || !file.type.startsWith("image/")) throw new Error("Choose an image file (PNG, JPG or WebP).");
  if (file.size > MAX_FILE_BYTES) throw new Error("This image is over 15 MB. Choose a smaller one.");
  const img = await readImage(file);
  const blob = await render(img, MAX_SIDE, 0.88);
  if (!blob) throw new Error("Could not process this image.");

  try {
    const path = `${crypto.randomUUID()}.${blob.type === "image/webp" ? "webp" : "jpg"}`;
    const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: "31536000" });
    if (!error) return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  } catch {
    // Fall through to the embedded copy.
  }

  let small = blob;
  for (const [side, quality] of [[1000, 0.8], [900, 0.7], [800, 0.6], [640, 0.5]]) {
    if (small.size <= MAX_EMBEDDED_BYTES) break;
    small = await render(img, side, quality);
  }
  if (small.size > MAX_EMBEDDED_BYTES * 1.5) throw new Error("This image is too detailed to store. Crop it or use a simpler one.");
  return toDataUrl(small);
}
