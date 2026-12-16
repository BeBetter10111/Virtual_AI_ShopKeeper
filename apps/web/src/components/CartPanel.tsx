import { useState } from "react";
import { api, ApiClientError } from "../services/apiClient";
import { useStore } from "../store/useStore";

const currency = new Intl.NumberFormat("en", { style: "currency", currency: "VND" });

export function CartPanel() {
  const cart = useStore((state) => state.cart);
  const openCheckout = useStore((state) => state.openCheckout);
  const order = useStore((state) => state.lastOrder);
  const [busy, setBusy] = useState(false);

  async function change(variantId: string, quantity: number) {
    setBusy(true);
    try {
      if (quantity) await api.setCartItemQuantity(variantId, quantity);
      else await api.removeFromCart(variantId);
    } catch (error) {
      useStore.getState().notify(error instanceof ApiClientError ? error.message : "Could not update the cart.", "warning");
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel" aria-label="Shopping cart">
    <h2>Your cart {cart?.item_count ? "(" + cart.item_count + ")" : ""}</h2>
    {order && <p role="status">Order confirmed. Reference <strong>{order.order_id}</strong></p>}
    {!cart?.items.length ? <p>Your cart is empty.</p> : <>
      <ul className="cart-items">{cart.items.map((item) => <li key={item.variant_id}>
        <strong>{item.name} · {item.size}</strong>
        <span>{currency.format(item.unit_price)}</span>
        <div className="controls">
          <button disabled={busy || item.quantity <= 1} aria-label={"Decrease quantity of " + item.name}
            onClick={() => void change(item.variant_id, item.quantity - 1)}>−</button>
          <span aria-label="Quantity">{item.quantity}</span>
          <button disabled={busy} aria-label={"Increase quantity of " + item.name}
            onClick={() => void change(item.variant_id, item.quantity + 1)}>+</button>
          <button disabled={busy} onClick={() => void change(item.variant_id, 0)}>Remove <span className="sr-only">{item.name}</span></button>
        </div>
      </li>)}</ul>
      <p>Total <strong>{currency.format(cart.total_amount)}</strong></p>
      <button className="primary" disabled={busy} onClick={openCheckout}>Checkout</button>
    </>}
  </section>;
}
