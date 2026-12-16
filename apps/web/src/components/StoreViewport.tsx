import type { StoreLayout } from "@contracts";
import { useRef, useState } from "react";
import { unityBridge } from "../bridge/unityBridge";
import { useUnityHost } from "../hooks/useUnityHost";
import { useStore } from "../store/useStore";

export function StoreViewport({ layout }: { layout: StoreLayout }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [retry, setRetry] = useState(0);
  const { progress, status, error } = useStore((state) => state.unity);
  const openInspector = useStore((state) => state.openInspector);
  useUnityHost(canvas, layout, retry);
  return (
    <section className="storefront" aria-label="Virtual store">
      <div className="viewport">
        <canvas key={retry} ref={canvas} aria-label="3D store. Use WASD to move, E to inspect, and Escape to release the mouse."
          tabIndex={status === "ready" ? 0 : -1} aria-hidden={status !== "ready"} />
        {status !== "ready" && <div className="viewport-message" role="status">
          {error ? <><p>{error}</p><button onClick={() => setRetry((count) => count + 1)}>Retry 3D store</button></>
            : <><p>Opening the 3D store…</p><progress value={progress} max={1} /></>}
        </div>}
      </div>
      <h2>Browse products</h2>
      <div className="catalog">
        {layout.shelves.map((shelf) => <section key={shelf.waypoint_id} className="shelf">
          <h3>Aisle {shelf.aisle_code}</h3>
          <ul>{shelf.products.map((product) => <li key={product.product_id}>
            <button className="link-button" onClick={() => openInspector(product.product_id)}>{product.name}</button>
          </li>)}</ul>
          {status === "ready" && <button onClick={() => unityBridge.navigateToWaypoint(shelf.waypoint_id)}>Go to aisle</button>}
        </section>)}
      </div>
    </section>
  );
}
