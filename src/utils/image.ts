/** Why a picture was refused: it has more pixels than allowed, or the decoder cannot read it. */
export class ImageError extends Error {
  constructor(readonly reason: "too_large" | "unreadable") {
    super(reason === "too_large" ? "the picture has too many pixels" : "the picture could not be read");
  }
}

const JPEG_QUALITY = 85;

/**
 * Decodes a picture and writes a new JPEG, longest side at most `maxSide` px. Only pixels come across: EXIF (including a GPS
 * position) and every other piece of metadata is dropped, because the file is made again from the decoded picture. Throws `ImageError`.
 */
export async function reencodeJpeg(
  bytes: Uint8Array,
  { maxPixels, maxSide }: { maxPixels: number; maxSide: number },
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  try {
    const source = new Bun.Image(bytes);
    const { width, height } = await source.metadata();
    // The header is read before any pixel is decoded, so a small file that claims a huge picture costs nothing.
    if (width * height > maxPixels) throw new ImageError("too_large");
    const scaled = Math.max(width, height) > maxSide ? source.resize(maxSide, maxSide, { fit: "inside" }) : source;
    const jpeg = await scaled.jpeg({ quality: JPEG_QUALITY }).bytes();
    const made = await new Bun.Image(jpeg).metadata();
    return { bytes: jpeg, width: made.width, height: made.height };
  } catch (error) {
    if (error instanceof ImageError) throw error;
    throw new ImageError("unreadable");
  }
}
