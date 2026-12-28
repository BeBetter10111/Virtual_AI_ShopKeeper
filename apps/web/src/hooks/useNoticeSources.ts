import { useEffect } from "react";
import { getText } from "../i18n";
import { useStore } from "../store/useStore";
import { cartChanges } from "../utils/cartChanges";

/** Reports cart and connection changes, whoever made them: the shopper or the shopkeeper. */
export function useNoticeSources(): void {
  useEffect(() => {
    let lost = false;
    return useStore.subscribe((state, before) => {
      const t = getText(state.language);
      if (state.cart !== before.cart) {
        for (const { kind, item } of cartChanges(before.cart, state.cart)) {
          const name = `${item.name} (${item.size})`;
          const message = kind === "removed" ? t.cartRemoved(name)
            : kind === "added" ? t.cartAdded(name, item.quantity) : t.cartReduced(name, item.quantity);
          state.notify(message, kind === "added" ? "success" : "info", "cart");
        }
      }
      if (state.connectionStatus === before.connectionStatus) return;
      if ((state.connectionStatus === "reconnecting" || state.connectionStatus === "disconnected") && !lost) {
        lost = true;
        state.notify(t.connectionLost, "warning", "connection");
      } else if (state.connectionStatus === "connected" && lost) {
        lost = false;
        state.notify(t.connectionRestored, "success", "connection");
      }
    });
  }, []);
}
