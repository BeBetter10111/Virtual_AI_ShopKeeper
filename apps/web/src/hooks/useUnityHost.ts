import type { StoreLayout } from "@contracts";
import { useEffect, type RefObject } from "react";
import { unityBridge, type UnityInstanceLike } from "../bridge/unityBridge";
import { useStore } from "../store/useStore";

interface UnityBuild {
  loaderUrl: string;
  dataUrl: string;
  frameworkUrl: string;
  codeUrl: string;
}

type UnityFactory = (
  canvas: HTMLCanvasElement,
  config: Omit<UnityBuild, "loaderUrl"> & { streamingAssetsUrl: string },
  onProgress: (progress: number) => void,
) => Promise<UnityInstanceLike>;

function loadScript(script: HTMLScriptElement, url: string, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Could not load the Unity loader."));
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    script.src = url;
    document.head.appendChild(script);
  });
}

export function useUnityHost(
  canvasRef: RefObject<HTMLCanvasElement>, layout: StoreLayout, retry: number,
): void {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const abort = new AbortController();
    const script = document.createElement("script");
    const setUnity = useStore.getState().setUnity;
    const host = window as Window & { createUnityInstance?: UnityFactory };
    let instance: UnityInstanceLike | undefined;
    let attached = false;
    let readyTimeout: number | undefined;

    const fail = () => {
      if (!abort.signal.aborted) {
        setUnity({ status: "error", error: "The 3D store is unavailable. Browse products below." });
      }
    };
    const unsubscribe = unityBridge.on("ON_STORE_READY", () => window.clearTimeout(readyTimeout));

    async function mount(target: HTMLCanvasElement) {
      setUnity({ status: "loading", error: null, progress: 0 });
      try {
        const base = new URL("/webgl-build/", location.origin);
        const response = await fetch(new URL("build.json", base), { signal: abort.signal });
        if (!response.ok) throw new Error("Unity build is missing");
        const build = await response.json() as UnityBuild;
        const url = (value: string) => {
          if (typeof value !== "string" || !value) throw new Error("Invalid Unity build manifest");
          const resolved = new URL(value, base);
          if (resolved.origin !== base.origin || !resolved.pathname.startsWith(base.pathname)) {
            throw new Error("Invalid Unity build path");
          }
          return resolved.href;
        };
        await loadScript(script, url(build.loaderUrl), abort.signal);
        const factory = host.createUnityInstance;
        if (!factory || abort.signal.aborted) return;
        instance = await factory(target, {
          dataUrl: url(build.dataUrl),
          frameworkUrl: url(build.frameworkUrl),
          codeUrl: url(build.codeUrl),
          streamingAssetsUrl: new URL("StreamingAssets", base).href,
        }, (progress) => {
          if (!abort.signal.aborted) setUnity({ progress: progress * 0.95 });
        });
        if (abort.signal.aborted) {
          await instance.Quit?.();
          return;
        }
        unityBridge.install();
        unityBridge.attach(instance);
        attached = true;
        readyTimeout = window.setTimeout(fail, 10_000);
        if (unityBridge.initStoreLayout(layout) !== "sent") {
          window.clearTimeout(readyTimeout);
          fail();
        }
      } catch {
        fail();
      }
    }

    void mount(canvas);
    return () => {
      abort.abort();
      window.clearTimeout(readyTimeout);
      unsubscribe();
      script.remove();
      if (attached) {
        unityBridge.detach();
        unityBridge.uninstall();
      }
      void instance?.Quit?.().catch(() => {});
    };
  }, [canvasRef, layout, retry]);
}
