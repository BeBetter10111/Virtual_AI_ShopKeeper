import { useState } from "react";
import { useText } from "../i18n";
import { api, describeError } from "../services/apiClient";
import { useStore } from "../store/useStore";
import { productKind } from "../utils/productLook";
import { ProductArt } from "./ProductArt";

export function CartPanel() {
  const { t, price } = useText();
  const cart = useStore((state) => state.cart);
  const layout = useStore((state) => state.layout);
  const openCheckout = useStore((state) => state.openCheckout);
  const order = useStore((state) => state.lastOrder);
  const [busy, setBusy] = useState(false);

  async function change(variantId: string, quantity: number) {
    setBusy(true);
    try {
      if (quantity) await api.setCartItemQuantity(variantId, quantity);
      else await api.removeFromCart(variantId);
    } catch (error) {
      useStore.getState().notify(describeError(error), "warning");
    } finally {
      setBusy(false);
    }
  }

  const kindOf = (productId: string) => {
    const shelf = layout?.shelves.find(({ products }) => products.some((item) => item.product_id === productId));
    return shelf ? productKind(shelf.waypoint_id) : null;
  };

  return <section className="panel" id="cart" tabIndex={-1} aria-label={t.yourCart}>
    <h2>{t.yourCart}{cart?.item_count ? <span className="count">{cart.item_count}</span> : null}</h2>
    {order && <p className="notice" role="status"><strong>{t.orderConfirmed}</strong> {t.orderReference}: <code>{order.order_id}</code></p>}
    {!cart?.items.length ? <div className="empty"><strong>{t.cartEmpty}</strong><p>{t.cartEmptyHint}</p></div> : <>
      <ul className="cart-items">{cart.items.map((item) => <li key={item.variant_id}>
        <ProductArt name={item.name} kind={kindOf(item.product_id)} />
        <div className="cart-line">
          <strong>{item.name}</strong>
          <strong>{price(item.unit_price * item.quantity)}</strong>
          <span className="hint">{t.size} {item.size}{item.quantity > 1 ? ` · ${price(item.unit_price)} ${t.each}` : ""}</span>
          <div className="cart-actions">
            <div className="stepper">
              <button disabled={busy || item.quantity <= 1} aria-label={t.decrease(item.name)}
                onClick={() => void change(item.variant_id, item.quantity - 1)}>−</button>
              <span><span className="sr-only">{t.quantity}: </span>{item.quantity}</span>
              <button disabled={busy} aria-label={t.increase(item.name)}
                onClick={() => void change(item.variant_id, item.quantity + 1)}>+</button>
            </div>
            <button className="quiet" disabled={busy} onClick={() => void change(item.variant_id, 0)}>
              {t.remove} <span className="sr-only">{item.name}</span></button>
          </div>
        </div>
      </li>)}</ul>
      <p className="total"><span>{t.total}</span><strong>{price(cart.total_amount)}</strong></p>
      <button className="primary wide" disabled={busy} onClick={openCheckout}>{t.checkout}</button>
    </>}
  </section>;
}
