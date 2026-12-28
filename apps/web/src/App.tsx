import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { CartPanel } from "./components/CartPanel";
import { CheckoutDialog } from "./components/CheckoutDialog";
import { FallbackChatPanel } from "./components/FallbackChatPanel";
import { Icon } from "./components/Icon";
import { NavRail } from "./components/NavRail";
import { OnboardingGate } from "./components/OnboardingGate";
import { PanelHost } from "./components/PanelHost";
import { StoreViewport } from "./components/StoreViewport";
import { Toasts } from "./components/Toasts";
import { useAppearance } from "./hooks/useAppearance";
import { useCartSync } from "./hooks/useCartSync";
import { useText } from "./i18n";
import { useMultimodalSession } from "./hooks/useMultimodalSession";
import { useNoticeSources } from "./hooks/useNoticeSources";
import { useWebcamVision } from "./hooks/useWebcamVision";
import { api } from "./services/apiClient";
import { useStore } from "./store/useStore";
import "./app.css";

const ProductInspector3D = lazy(() => import("./components/ProductInspector3D").then(
  ({ ProductInspector3D }) => ({ default: ProductInspector3D }),
));

/** Scrolls to a panel and moves keyboard focus with it. */
function jumpTo(id: string) {
  const panel = document.getElementById(id);
  panel?.scrollIntoView({ block: "start" });
  panel?.focus({ preventScroll: true });
}

function Store({ sessionId }: { sessionId: string }) {
  const { t } = useText();
  const connection = useStore((state) => state.connectionStatus);
  const layout = useStore((state) => state.layout);
  const { inspectorProductId, checkoutOpen } = useStore((state) => state.ui);
  const permissions = useStore((state) => state.devicePermissions);
  const video = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState(false);
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [layoutError, setLayoutError] = useState(false);
  const [retry, setRetry] = useState(0);
  const session = useMultimodalSession();
  useNoticeSources();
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
    <div className="app">
      <NavRail jumpTo={jumpTo} />
      <div className="page">
      <header>
        <div className="brand">
          <h1>Virtual AI Shopkeeper</h1>
          <span className={"connection " + connection} role="status">{t.connection[connection]}</span>
        </div>
        <form className="search" role="search" onSubmit={(event) => { event.preventDefault(); jumpTo("catalog"); }}>
          <Icon name="search" />
          <input type="search" aria-label={t.search} placeholder={t.searchPlaceholder} value={query} maxLength={100}
            onChange={(event) => setQuery(event.target.value)} />
        </form>
      </header>
      <main className="store-grid">
        <div>
          {layout && <StoreViewport layout={layout} query={query} clearQuery={() => setQuery("")} />}
          {!layout && <div className="panel" role="status">
            {layoutError ? <><p>{t.catalogFailed}</p><button onClick={() => {
              setLayoutError(false);
              setRetry((value) => value + 1);
            }}>{t.catalogRetry}</button></> : <p>{t.catalogLoading}</p>}
          </div>}
        </div>
        <aside>
          <FallbackChatPanel sendText={session.sendText}>
            <div className="devices">
              <label>{t.microphone} <select value={session.audioMode} onChange={(event) => {
                const mode = event.target.value;
                if (mode === "ptt" || mode === "vad" || mode === "off") void session.changeAudioMode(mode);
              }}>
                <option value="off">{t.micOff}</option><option value="ptt">{t.micPtt}</option><option value="vad">{t.micVad}</option>
              </select></label>
              <div className="device">
                <span aria-hidden="true">{t.camera}</span>
                <button onClick={() => {
                  if (camera && cameraBlocked) {
                    useStore.getState().setDevicePermission("camera", "unknown");
                    setCameraAttempt((attempt) => attempt + 1);
                  } else {
                    setCamera(!camera);
                  }
                }}><span className="sr-only">{t.camera}: </span>{camera && !cameraBlocked ? t.cameraOff : t.cameraOn}</button>
              </div>
            </div>
            {session.audioMode === "ptt" && <button className="talk wide" onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              session.pushToTalk(true);
            }} onPointerUp={() => session.pushToTalk(false)} onPointerCancel={() => session.pushToTalk(false)}
              onLostPointerCapture={() => session.pushToTalk(false)}
              onKeyDown={(event) => { if ((event.key === " " || event.key === "Enter") && !event.repeat) session.pushToTalk(true); }}
              onKeyUp={(event) => { if (event.key === " " || event.key === "Enter") session.pushToTalk(false); }}
              onBlur={() => session.pushToTalk(false)}>{t.holdToTalk}</button>}
            {microphoneBlocked && <p className="notice" role="status">{t.micBlocked}</p>}
            <video ref={video} autoPlay muted playsInline hidden={!camera || cameraBlocked} aria-label={t.cameraPreview} />
            {cameraBlocked && <p className="notice" role="status">{t.cameraBlocked}</p>}
          </FallbackChatPanel>
          <CartPanel />
        </aside>
      </main>
      </div>
      <Toasts />
      <PanelHost />
      {inspectorProductId && !checkoutOpen && <Suspense fallback={<p role="status">{t.productLoading}</p>}>
        <ProductInspector3D key={inspectorProductId} productId={inspectorProductId} />
      </Suspense>}
      {checkoutOpen && <CheckoutDialog />}
    </div>
  );
}

export default function App() {
  const sessionId = useStore((state) => state.session.sessionId);
  useAppearance();
  return sessionId ? <Store key={sessionId} sessionId={sessionId} /> : <OnboardingGate />;
}
