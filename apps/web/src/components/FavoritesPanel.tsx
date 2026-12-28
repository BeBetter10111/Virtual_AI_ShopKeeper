import { useText } from "../i18n";
import { useStore } from "../store/useStore";
import { productKind } from "../utils/productLook";
import { ProductArt } from "./ProductArt";

export function FavoritesPanel() {
  const { t, price } = useText();
  const favorites = useStore((state) => state.favorites);
  const layout = useStore((state) => state.layout);
  const { closePanel, openInspector, toggleFavorite } = useStore.getState();
  if (!layout) return <p role="status">{t.catalogLoading}</p>;
  const saved = layout.shelves.flatMap((shelf) => shelf.products
    .filter((product) => favorites.includes(product.product_id))
    .map((product) => ({ ...product, kind: productKind(shelf.waypoint_id) })));

  if (!saved.length) return <div className="empty"><strong>{t.favoritesEmpty}</strong><p>{t.favoritesEmptyHint}</p></div>;
  return <>
    <ul className="cart-items">{saved.map((product) => <li key={product.product_id}>
      <ProductArt name={product.name} kind={product.kind} />
      <div className="cart-line">
        <strong>{product.name}</strong><strong>{price(product.base_price)}</strong>
        <div className="cart-actions">
          <button onClick={() => { closePanel(); openInspector(product.product_id); }}>
            {t.chooseSize}<span className="sr-only"> {product.name}</span></button>
          <button className="quiet" onClick={() => toggleFavorite(product.product_id)}>
            {t.remove}<span className="sr-only"> {product.name}</span></button>
        </div>
      </div>
    </li>)}</ul>
    <p className="hint">{t.favoritesHint}</p>
  </>;
}
