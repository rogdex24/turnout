import { ImageError, reencodeJpeg } from "../utils/image.js";
import { AppError } from "./errors.js";

export type ImageKind = "jpeg" | "png" | "heic";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"]);

/** What the bytes are, by their first bytes. The file name and the content type the caller sent are never trusted. */
export function sniffImage(bytes: Uint8Array): ImageKind | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes.length >= PNG_SIGNATURE.length && PNG_SIGNATURE.every((value, index) => bytes[index] === value)) return "png";
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.subarray(4, 8)) === "ftyp" &&
    HEIC_BRANDS.has(String.fromCharCode(...bytes.subarray(8, 12)))
  )
    return "heic";
  return null;
}

/** How many uploads are decoded, re-encoded or inflated at the same time. A 40 megapixel picture decodes to about 160 MB. */
export const UPLOAD_CONCURRENCY = 2;

/** Runs `job` once fewer than `limit` jobs are running; the rest wait in order. */
export function limitConcurrency(limit: number): <T>(job: () => Promise<T>) => Promise<T> {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async (job) => {
    if (running >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    else running += 1;
    try {
      return await job();
    } finally {
      // The slot passes straight to the next job in line, so `running` only drops when nobody waits.
      const next = waiting.shift();
      if (next === undefined) running -= 1;
      else next();
    }
  };
}

/**
 * The work is already off the JS thread (Bun.Image decodes and encodes on its own threads, zlib's async inflate on the thread
 * pool), so a request never stalls the site or the ticker. This bounds how much of it runs at once, so a burst of uploads cannot
 * take every core or the memory.
 */
export const uploadSlots = limitConcurrency(UPLOAD_CONCURRENCY);

export const PHOTO_MAX_SIDE = 1080;

/** A profile photo: a new JPEG, longest side at most 1080 px, no metadata (`utils/image.ts`). */
export async function reencodePhoto(bytes: Uint8Array, maxPixels: number): Promise<Uint8Array> {
  try {
    return (await uploadSlots(() => reencodeJpeg(bytes, { maxPixels, maxSide: PHOTO_MAX_SIDE }))).bytes;
  } catch (error) {
    if (!(error instanceof ImageError)) throw error;
    if (error.reason === "too_large") {
      throw new AppError(413, "file_too_large", "that picture is too large, send one under 40 megapixels");
    }
    throw new AppError(400, "unsupported_type", "that picture could not be read, try a JPEG or PNG");
  }
}
