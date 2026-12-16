import type { NormalizedLandmark } from "@mediapipe/tasks-vision";

export const MAX_ROI_BYTES = 64 * 1024;
const MAX_SIZE = 320;
const JPEG_QUALITY = 0.7;

export async function cropItem(
  frame: ImageBitmap,
  hand: NormalizedLandmark[] | undefined,
): Promise<string | null> {
  let centerX = frame.width / 2;
  let centerY = frame.height / 2;
  let size = Math.min(frame.width, frame.height) * 0.8;
  if (hand?.length) {
    const xs = hand.map((landmark) => landmark.x * frame.width);
    const ys = hand.map((landmark) => landmark.y * frame.height);
    const left = Math.min(...xs);
    const right = Math.max(...xs);
    const top = Math.min(...ys);
    const bottom = Math.max(...ys);
    centerX = (left + right) / 2;
    centerY = top * 0.65 + bottom * 0.35;
    size = Math.max(right - left, bottom - top, 80) * 2.4;
  }
  size = Math.min(frame.width, frame.height, size);
  const x = Math.max(0, Math.min(frame.width - size, centerX - size / 2));
  const y = Math.max(0, Math.min(frame.height - size, centerY - size / 2));
  let outputSize = Math.min(MAX_SIZE, Math.ceil(size));
  const canvas = new OffscreenCanvas(outputSize, outputSize);
  const context = canvas.getContext("2d");
  if (!context) return null;
  while (outputSize >= 64) {
    canvas.width = canvas.height = outputSize;
    context.drawImage(frame, x, y, size, size, 0, 0, outputSize, outputSize);
    const jpeg = await canvas.convertToBlob({ type: "image/jpeg", quality: JPEG_QUALITY });
    if (jpeg.type === "image/jpeg" && jpeg.size <= MAX_ROI_BYTES) {
      const bytes = new Uint8Array(await jpeg.arrayBuffer());
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 16_384) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 16_384));
      }
      return btoa(binary);
    }
    outputSize = Math.floor(outputSize * 0.75);
  }
  return null;
}
