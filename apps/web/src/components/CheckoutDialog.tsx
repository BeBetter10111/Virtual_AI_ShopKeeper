import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { useText } from "../i18n";
import { api, describeError } from "../services/apiClient";
import { useStore } from "../store/useStore";

export function CheckoutDialog() {
  const { t, price } = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  const cart = useStore((state) => state.cart);
  const close = useStore((state) => state.closeCheckout);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // A layout effect closes the dialog while it is still on the page, so the browser can
  // return keyboard focus to the button that opened it.
  useLayoutEffect(() => {
    const element = dialog.current;
    if (document.pointerLockElement) document.exitPointerLock();
    element?.showModal();
    return () => element?.close();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const shipping = {
      full_name: String(form.get("name") ?? "").trim(),
      address: String(form.get("address") ?? "").trim(),
      phone: String(form.get("phone") ?? "").trim(),
    };
    if (Object.values(shipping).some((value) => !value)) {
      setError(t.shippingMissing);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const order = await api.checkout(shipping);
      useStore.getState().notify(t.orderPlaced(order.order_id), "success", "orders");
      close();
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setBusy(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby="checkout-title" onCancel={(event) => {
    event.preventDefault();
    if (!busy) close();
  }}>
    <div className="modal-heading">
      <h2 id="checkout-title">{t.checkout}</h2><button disabled={busy} onClick={close}>{t.close}</button>
    </div>
    {!cart?.items.length ? <p>{t.cartEmpty}</p> : <form onSubmit={(event) => void submit(event)}>
      <div className="summary">
        <ul>{cart.items.map((item) => <li key={item.variant_id}>
          <span>{item.quantity} × {item.name} ({item.size})</span><span>{price(item.unit_price * item.quantity)}</span>
        </li>)}</ul>
        <p className="total"><span>{t.total}</span><strong>{price(cart.total_amount)}</strong></p>
      </div>
      <p className="hint">{t.simulated}</p>
      <label>{t.fullName} <input name="name" autoComplete="name" required /></label>
      <label>{t.address} <textarea name="address" autoComplete="street-address" required /></label>
      <label>{t.phone} <input name="phone" type="tel" autoComplete="tel" required /></label>
      {error && <p className="alert" role="alert">{error}</p>}
      <button className="primary wide" disabled={busy}>{busy ? t.placingOrder : t.placeOrder}</button>
    </form>}
  </dialog>;
}
