import type { CartItem, CartSummary } from "@contracts";

export interface CartChange {
  kind: "added" | "reduced" | "removed";
  item: CartItem;
}

/**
 * What changed between two versions of the same cart. A different cart (the empty one
 * opened after checkout) is not a change made by the shopper, so it reports nothing.
 */
export function cartChanges(before: CartSummary | null, after: CartSummary | null): CartChange[] {
  if (!before || !after || before.cart_id !== after.cart_id) return [];
  const old = new Map(before.items.map((item) => [item.variant_id, item]));
  const changes: CartChange[] = [];
  for (const item of after.items) {
    const previous = old.get(item.variant_id)?.quantity ?? 0;
    if (item.quantity > previous) changes.push({ kind: "added", item });
    if (item.quantity < previous) changes.push({ kind: "reduced", item });
    old.delete(item.variant_id);
  }
  for (const item of old.values()) changes.push({ kind: "removed", item });
  return changes;
}
