import { useEffect } from "react";
import { unityBridge } from "../bridge/unityBridge";
import { api, ApiClientError, describeError } from "../services/apiClient";
import { useStore } from "../store/useStore";

export function useCartSync(): void {
  const sessionId = useStore((state) => state.session.sessionId);
  const cart = useStore((state) => state.cart);
  const unity = useStore((state) => state.unity.status);

  useEffect(() => {
    if (!sessionId) return;
    let current = true;
    void api.getCart().catch((error: unknown) => {
      if (current && error instanceof ApiClientError) useStore.getState().notify(describeError(error), "warning");
    });
    return () => { current = false; };
  }, [sessionId]);

  useEffect(() => {
    if (unity === "ready" && cart) unityBridge.updateCartBadge(cart.item_count, cart.total_amount);
  }, [cart, unity]);
}
