// The API has no product photos in the catalog, so the illustrations are
// derived from the shelf.

export type ProductKind = "shirt" | "jacket" | "pants" | "shoes";

export function productKind(waypointId: string): ProductKind | null {
  if (waypointId.includes("SHIRTS")) return "shirt";
  if (waypointId.includes("JACKETS")) return "jacket";
  if (waypointId.includes("PANTS")) return "pants";
  if (waypointId.includes("SHOES")) return "shoes";
  return null;
}
