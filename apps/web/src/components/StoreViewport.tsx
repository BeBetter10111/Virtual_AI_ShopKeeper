import type { StoreLayout } from "@contracts";
import { useRef, useState } from "react";
import { unityBridge } from "../bridge/unityBridge";
import { useUnityHost } from "../hooks/useUnityHost";
import { useText } from "../i18n";
import { useStore } from "../store/useStore";

export function StoreViewport({ layout }: { layout: StoreLayout }) {
  const { t } = useText();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [retry, setRetry] = useState(0);
  const { progress, status } = useStore((state) => state.unity);
  const openInspector = useStore((state) => state.openInspector);
  useUnityHost(canvas, layout, retry);

  // Without a Unity build only a one-line notice is shown. The canvas stays mounted
  // because useUnityHost needs it to start loading.
  const stage = status === "ready" || (status === "loading" && progress > 0);

  return (
    <section className="storefront" aria-label={t.store3d}>
      <div className={stage ? "viewport" : "viewport viewport-notice"}>
        <canvas key={retry} ref={canvas} aria-label={t.store3dHelp}
          tabIndex={status === "ready" ? 0 : -1} aria-hidden={status !== "ready"} />
        {status !== "ready" && <div className="viewport-message" role="status">
          {status === "error"
            ? <><p>{t.store3dUnavailable}</p><button onClick={() => setRetry((count) => count + 1)}>{t.store3dRetry}</button></>
            : <><p>{t.store3dLoading}</p><progress value={progress} max={1} aria-label={t.store3dLoading} /></>}
        </div>}
      </div>
      <h2>{t.products}</h2>
      <div className="catalog">
        {layout.shelves.map((shelf) => <section key={shelf.waypoint_id} className="shelf">
          <h3>{t.aisle(shelf.aisle_code)}</h3>
          <ul>{shelf.products.map((product) => <li key={product.product_id}>
            <button className="link-button" onClick={() => openInspector(product.product_id)}>{product.name}</button>
          </li>)}</ul>
          {status === "ready" && <button onClick={() => unityBridge.navigateToWaypoint(shelf.waypoint_id)}>{t.goToAisle(shelf.aisle_code)}</button>}
        </section>)}
      </div>
    </section>
  );
}
