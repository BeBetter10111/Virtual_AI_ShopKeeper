import type { StoreLayout } from "@contracts";
import { useRef, useState } from "react";
import { unityBridge } from "../bridge/unityBridge";
import { useUnityHost } from "../hooks/useUnityHost";
import { getText, useText } from "../i18n";
import { useStore } from "../store/useStore";
import { matchesQuery, sortProducts, type SortOrder } from "../utils/catalog";
import { productKind } from "../utils/productLook";
import { Icon } from "./Icon";
import { ProductArt } from "./ProductArt";

const SORT_ORDERS: readonly SortOrder[] = ["default", "price-asc", "price-desc", "name"];

interface Props {
  layout: StoreLayout;
  query: string;
  clearQuery: () => void;
}

export function StoreViewport({ layout, query, clearQuery }: Props) {
  const { t, price } = useText();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [retry, setRetry] = useState(0);
  const [filter, setFilter] = useState<string | null>(null);
  const [order, setOrder] = useState<SortOrder>("default");
  const favorites = useStore((state) => state.favorites);
  const toggleFavorite = useStore((state) => state.toggleFavorite);
  const { progress, status } = useStore((state) => state.unity);
  const openInspector = useStore((state) => state.openInspector);
  useUnityHost(canvas, layout, retry);

  // Without a Unity build only a one-line notice is shown. The canvas stays mounted
  // because useUnityHost needs it to start loading.
  const stage = status === "ready" || (status === "loading" && progress > 0);
  const shelves = layout.shelves.filter((shelf) => shelf.products.length);
  const visible = shelves.filter((shelf) => !filter || shelf.waypoint_id === filter);
  const label = (shelf: StoreLayout["shelves"][number]) => {
    const kind = productKind(shelf.waypoint_id);
    return kind ? t.kinds[kind] : t.aisle(shelf.aisle_code);
  };
  // Product names are English, so the type is searchable in both languages.
  const words = (shelf: StoreLayout["shelves"][number], name: string) => {
    const kind = productKind(shelf.waypoint_id);
    return kind ? `${name} ${getText("vi").kinds[kind]} ${getText("en").kinds[kind]}` : name;
  };
  const products = sortProducts(visible.flatMap((shelf) => shelf.products
    .filter((product) => matchesQuery(words(shelf, product.name), query))
    .map((product) => ({ ...product, shelf }))), order);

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
      <div className="catalog-heading" id="catalog" tabIndex={-1}>
        <h2>{t.products} <span className="hint" role="status">{t.resultCount(products.length)}</span></h2>
        <label className="inline"><span>{t.sort}</span>
          <select value={order} onChange={(event) =>
            setOrder(SORT_ORDERS.find((item) => item === event.target.value) ?? "default")}>
            {SORT_ORDERS.map((item) => <option key={item} value={item}>{t.sortOrders[item]}</option>)}
          </select></label>
        <div className="chips" role="group" aria-label={t.filter}>
          <button className="chip" aria-pressed={!filter} onClick={() => setFilter(null)}>{t.all}</button>
          {shelves.map((shelf) => <button key={shelf.waypoint_id} className="chip"
            aria-pressed={filter === shelf.waypoint_id} onClick={() => setFilter(shelf.waypoint_id)}>{label(shelf)}</button>)}
        </div>
      </div>
      {status === "ready" && <div className="chips aisles">{visible.map((shelf) =>
        <button key={shelf.waypoint_id} onClick={() => unityBridge.navigateToWaypoint(shelf.waypoint_id)}>
          {t.goToAisle(shelf.aisle_code)}</button>)}</div>}
      {!products.length && <div className="empty"><strong>{t.nothingFound}</strong><p>{t.nothingFoundHint}</p>
        <button onClick={() => { setFilter(null); clearQuery(); }}>{t.showAll}</button></div>}
      <ul className="catalog">{products.map(({ shelf, ...product }) =>
        <li key={product.product_id}>
          <button className="product-card" onClick={() => openInspector(product.product_id)}>
            <ProductArt name={product.name} kind={productKind(shelf.waypoint_id)} />
            <span className="product-name">{product.name}</span>
            <span className="product-meta"><strong>{price(product.base_price)}</strong><span>{t.aisle(shelf.aisle_code)}</span></span>
          </button>
          <button className="icon-button favorite" aria-label={t.addFavorite(product.name)}
            aria-pressed={favorites.includes(product.product_id)} onClick={() => toggleFavorite(product.product_id)}>
            <Icon name="heart" filled={favorites.includes(product.product_id)} /></button>
        </li>)}</ul>
    </section>
  );
}
