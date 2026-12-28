import type { CvFrameRoiMessage } from "@contracts";
import { useEffect, type RefObject } from "react";
import { getText } from "../i18n";
import { useStore } from "../store/useStore";
import type { VisionResult } from "../workers/visionWorker";

export function useWebcamVision(
  enabled: boolean,
  videoRef: RefObject<HTMLVideoElement>,
  onRoi: (payload: CvFrameRoiMessage["payload"]) => void,
  attempt: number,
): void {
  useEffect(() => {
    if (!enabled || !videoRef.current) return;
    const video = videoRef.current;
    const store = useStore.getState;
    let stopped = false;
    let inFlight = false;
    let lastRoiAt = Number.NEGATIVE_INFINITY;
    let timer: number | undefined;
    let media: MediaStream | undefined;
    let worker: Worker | undefined;
    const devices = navigator.mediaDevices;

    function release() {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibilityChanged);
      devices?.removeEventListener("devicechange", deviceChanged);
      worker?.terminate();
      media?.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
    }

    function fail(error?: string, denied = false) {
      if (stopped) return;
      release();
      store().setDevicePermission("camera", denied ? "denied" : "unavailable");
      if (error) store().notify(getText().cameraSearchFailed, "warning");
    }

    function deviceChanged() {
      if (media?.getVideoTracks().every((track) => track.readyState === "ended")) fail();
    }

    const frameInterval = () => store().performanceMode === "low" ? 2_000 : 500;

    async function capture() {
      if (stopped || document.hidden) return;
      const delay = frameInterval();
      timer = window.setTimeout(() => void capture(), delay);
      if (inFlight || !worker || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
      inFlight = true;
      try {
        const frame = await createImageBitmap(video);
        if (stopped || document.hidden) {
          frame.close();
          inFlight = false;
        } else {
          worker.postMessage(frame, [frame]);
        }
      } catch {
        fail("The camera stopped sending frames. Try uploading a photo.");
      }
    }

    function visibilityChanged() {
      window.clearTimeout(timer);
      if (!document.hidden) void capture();
    }

    async function start() {
      if (!devices || typeof OffscreenCanvas === "undefined") {
        fail();
        return;
      }
      try {
        const stream = await devices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 } },
        });
        if (stopped) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        media = stream;
        for (const track of stream.getVideoTracks()) track.onended = () => fail();
        devices.addEventListener("devicechange", deviceChanged);
        video.srcObject = stream;
        await video.play();
        if (stopped) return;
        worker = new Worker(new URL("../workers/visionWorker.ts", import.meta.url), { type: "module" });
        worker.onmessage = ({ data }: MessageEvent<VisionResult>) => {
          inFlight = false;
          if (data.error) {
            fail(data.error);
          } else if (!document.hidden && data.imageBase64 && performance.now() - lastRoiAt >= frameInterval()) {
            lastRoiAt = performance.now();
            onRoi({
              image_base64: data.imageBase64,
              hand_confidence: data.confidence,
              gaze_target_product_id: store().player.gazeProductId,
            });
          }
        };
        worker.onerror = () => fail("Camera search is unavailable. Try uploading a photo.");
        store().setDevicePermission("camera", "granted");
        document.addEventListener("visibilitychange", visibilityChanged);
        void capture();
      } catch (error) {
        fail(undefined, error instanceof DOMException && error.name === "NotAllowedError");
      }
    }

    void start();
    return release;
  }, [attempt, enabled, onRoi, videoRef]);
}
