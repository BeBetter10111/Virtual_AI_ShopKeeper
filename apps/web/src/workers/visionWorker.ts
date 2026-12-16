import { HandLandmarker } from "@mediapipe/tasks-vision";
import wasmLoaderPath from "@mediapipe/tasks-vision/vision_wasm_module_internal.js?url";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url";
import { cropItem } from "../utils/imageCropper";

const MODEL_URL = import.meta.env.VITE_HAND_MODEL_URL ??
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const worker = self as unknown as {
  onmessage: ((event: MessageEvent<ImageBitmap>) => Promise<void>) | null;
  postMessage: (message: VisionResult) => void;
};

export interface VisionResult {
  imageBase64: string | null;
  confidence: number;
  error?: string;
}

let landmarker: Promise<HandLandmarker> | undefined;
worker.onmessage = async ({ data: frame }) => {
  try {
    landmarker ??= HandLandmarker.createFromOptions(
      {
        wasmLoaderPath: new URL(wasmLoaderPath, location.href).href,
        wasmBinaryPath: new URL(wasmBinaryPath, location.href).href,
      },
      {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" },
        runningMode: "VIDEO",
        numHands: 1,
      },
    );
    const model = await landmarker;
    const hands = model.detectForVideo(frame, performance.now());
    const imageBase64 = await cropItem(frame, hands.landmarks[0]);
    worker.postMessage({ imageBase64, confidence: hands.handedness[0]?.[0]?.score ?? 0 });
  } catch (error) {
    console.warn("Camera worker could not produce a frame.", error);
    worker.postMessage({ imageBase64: null, confidence: 0, error: "Camera search could not start. Try uploading a photo." });
  } finally {
    frame.close();
  }
};
