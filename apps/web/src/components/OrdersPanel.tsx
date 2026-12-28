import type { OrderHistoryEntry } from "@contracts";
import { useEffect, useState } from "react";
import { useText } from "../i18n";
import { api, describeError } from "../services/apiClient";

export function OrdersPanel() {
  const { t, price, dateTime } = useText();
  const [orders, setOrders] = useState<OrderHistoryEntry[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    void api.getOrders().then((history) => { if (current) setOrders(history.orders); })
      .catch((failure: unknown) => { if (current) setError(describeError(failure)); });
    return () => { current = false; };
  }, [attempt]);

  if (error) {
    return <>
      <p className="alert" role="alert">{error}</p>
      <button onClick={() => { setError(""); setAttempt((count) => count + 1); }}>{t.retry}</button>
    </>;
  }
  if (!orders) return <p role="status">{t.ordersLoading}</p>;
  if (!orders.length) return <div className="empty"><strong>{t.ordersEmpty}</strong><p>{t.ordersEmptyHint}</p></div>;
  return <ul className="entries">{orders.map(({ order, created_at }, index) => <li key={order.order_id}>
    <details open={index === 0}>
      <summary><span className="order-heading">
        <span>{dateTime(created_at)}</span><strong>{price(order.total_amount)}</strong></span></summary>
      <div className="order-detail">
        <ul>{order.items.map((item) => <li key={item.variant_id}>
          <span>{item.quantity} × {item.name} ({item.size})</span><span>{price(item.unit_price * item.quantity)}</span>
        </li>)}</ul>
        <p className="hint">{t.orderReference}: <code>{order.order_id}</code></p>
      </div>
    </details>
  </li>)}</ul>;
}
