// The API has no product photos or colors in the catalog, so the illustrations are
// derived from the shelf and the product name.

export type ProductKind = "shirt" | "jacket" | "pants" | "shoes";

export function productKind(waypointId: string): ProductKind | null {
  if (waypointId.includes("SHIRTS")) return "shirt";
  if (waypointId.includes("JACKETS")) return "jacket";
  if (waypointId.includes("PANTS")) return "pants";
  if (waypointId.includes("SHOES")) return "shoes";
  return null;
}

const COLORS: readonly [RegExp, string][] = [
  [/brick/i, "#a83232"],
  [/red/i, "#b22222"],
  [/denim/i, "#4f6d8f"],
  [/navy|blue/i, "#1f3a5f"],
  [/black/i, "#2a2c2f"],
  [/white|linen/i, "#f4f1e8"],
  [/beige/i, "#c8b79a"],
  [/khaki/i, "#b5a27a"],
  [/gr[ea]y/i, "#808080"],
  [/brown/i, "#5c3a21"],
];

export function productColor(name: string): string {
  return COLORS.find(([pattern]) => pattern.test(name))?.[1] ?? "#7f6f5e";
}
