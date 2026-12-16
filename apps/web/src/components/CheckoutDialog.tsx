import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiClientError } from "../services/apiClient";
import { useStore } from "../store/useStore";

const currency = new Intl.NumberFormat("en", { style: "currency", currency: "VND" });

export function CheckoutDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  const cart = useStore((state) => state.cart);
  const close = useStore((state) => state.closeCheckout);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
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
      setError("Enter a name, delivery address, and phone number.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.checkout(shipping);
      close();
    } catch (failure) {
      setError(failure instanceof ApiClientError ? failure.message : "Could not place the order.");
    } finally {
      setBusy(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby="checkout-title" onCancel={(event) => {
    event.preventDefault();
    if (!busy) close();
  }}>
    <div className="modal-heading">
      <h2 id="checkout-title">Checkout</h2><button disabled={busy} onClick={close}>Close</button>
    </div>
    {!cart?.items.length ? <p>Your cart is empty.</p> : <form onSubmit={(event) => void submit(event)}>
      <p>{cart.item_count} items · <strong>{currency.format(cart.total_amount)}</strong></p>
      <p>Payment is simulated.</p>
      <label>Full name <input name="name" autoComplete="name" required /></label>
      <label>Delivery address <textarea name="address" autoComplete="street-address" required /></label>
      <label>Phone number <input name="phone" type="tel" autoComplete="tel" required /></label>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? "Placing order…" : "Place order"}</button>
    </form>}
  </dialog>;
}
