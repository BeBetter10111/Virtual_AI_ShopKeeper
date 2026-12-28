import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { AccessibilityHUD } from "./components/AccessibilityHUD";
import { CartPanel } from "./components/CartPanel";
import { CheckoutDialog } from "./components/CheckoutDialog";
import { FallbackChatPanel } from "./components/FallbackChatPanel";
import { OnboardingGate } from "./components/OnboardingGate";
import { StoreViewport } from "./components/StoreViewport";
import { useCartSync } from "./hooks/useCartSync";
import { useText } from "./i18n";
import { useMultimodalSession } from "./hooks/useMultimodalSession";
import { useWebcamVision } from "./hooks/useWebcamVision";
import { api } from "./services/apiClient";
import { useStore } from "./store/useStore";
import "./app.css";

const ProductInspector3D = lazy(() => import("./components/ProductInspector3D").then(
  ({ ProductInspector3D }) => ({ default: ProductInspector3D }),
));

function Store({ sessionId }: { sessionId: string }) {
  const { t } = useText();
  const layout = useStore((state) => state.layout);
  const { inspectorProductId, checkoutOpen } = useStore((state) => state.ui);
  const permissions = useStore((state) => state.devicePermissions);
  const highContrast = useStore((state) => state.highContrast);
  const video = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState(false);
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const [layoutError, setLayoutError] = useState(false);
  const [retry, setRetry] = useState(0);
  const session = useMultimodalSession();
  useCartSync();
  useWebcamVision(camera, video, session.sendRoi, cameraAttempt);

  useEffect(() => {
    let current = true;
    void api.getStoreLayout().catch(() => { if (current) setLayoutError(true); });
    return () => { current = false; };
  }, [sessionId, retry]);

  const blocked = (permission: string) => permission === "denied" || permission === "unavailable";
  const cameraBlocked = blocked(permissions.camera);
  const microphoneBlocked = blocked(permissions.microphone);
  return (
    <div className={highContrast ? "app high-contrast" : "app"}>
      <header>
        <div><h1>Virtual AI Shopkeeper</h1><AccessibilityHUD /></div>
        <button onClick={() => useStore.getState().clearSession()}>Leave store</button>
      </header>
      <main className="store-grid">
        <div>
          {layout && <StoreViewport layout={layout} />}
          {!layout && <div className="panel" role="status">
            {layoutError ? <><p>{t.catalogFailed}</p><button onClick={() => {
              setLayoutError(false);
              setRetry((value) => value + 1);
            }}>{t.catalogRetry}</button></> : <p>{t.catalogLoading}</p>}
          </div>}
        </div>
        <aside>
          <section className="panel" aria-label="Voice and camera controls">
            <h2>Voice and camera</h2>
            <label>Microphone <select value={session.audioMode} onChange={(event) => {
              const mode = event.target.value;
              if (mode === "ptt" || mode === "vad" || mode === "off") void session.changeAudioMode(mode);
            }}>
              <option value="off">Off</option><option value="ptt">Push to talk</option><option value="vad">Detect speech</option>
            </select></label>
            {session.audioMode === "ptt" && <button className="talk" onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              session.pushToTalk(true);
            }} onPointerUp={() => session.pushToTalk(false)} onPointerCancel={() => session.pushToTalk(false)}
              onLostPointerCapture={() => session.pushToTalk(false)}
              onKeyDown={(event) => { if ((event.key === " " || event.key === "Enter") && !event.repeat) session.pushToTalk(true); }}
              onKeyUp={(event) => { if (event.key === " " || event.key === "Enter") session.pushToTalk(false); }}
              onBlur={() => session.pushToTalk(false)}>Hold to talk</button>}
            {microphoneBlocked && <p role="status">Microphone unavailable. Use text chat below.</p>}
            <button onClick={() => {
              if (camera && cameraBlocked) {
                useStore.getState().setDevicePermission("camera", "unknown");
                setCameraAttempt((attempt) => attempt + 1);
              } else {
                setCamera(!camera);
              }
            }}>{camera && !cameraBlocked ? "Turn camera off" : "Turn camera on"}</button>
            <video ref={video} autoPlay muted playsInline hidden={!camera || cameraBlocked} aria-label="Camera preview" />
            {cameraBlocked && <p role="status">Camera unavailable. Upload a photo below.</p>}
          </section>
          <FallbackChatPanel sendText={session.sendText} />
          <CartPanel />
        </aside>
      </main>
      {inspectorProductId && !checkoutOpen && <Suspense fallback={<p role="status">{t.productLoading}</p>}>
        <ProductInspector3D key={inspectorProductId} productId={inspectorProductId} />
      </Suspense>}
      {checkoutOpen && <CheckoutDialog />}
    </div>
  );
}

export default function App() {
  const sessionId = useStore((state) => state.session.sessionId);
  const language = useStore((state) => state.language);
  useEffect(() => { document.documentElement.lang = language; }, [language]);
  return sessionId ? <Store key={sessionId} sessionId={sessionId} /> : <OnboardingGate />;
}
