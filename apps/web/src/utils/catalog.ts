export type SortOrder = "default" | "price-asc" | "price-desc" | "name";

/** Lower case without accents, so "áo" and "AO" compare equal. */
export const foldText = (text: string): string =>
  text.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/đ/gi, "d").toLowerCase().trim();

/** True when every word of the query appears somewhere in the text. */
export function matchesQuery(text: string, query: string): boolean {
  const target = foldText(text);
  return foldText(query).split(/\s+/).every((word) => target.includes(word));
}

export function sortProducts<T extends { name: string; base_price: number }>(
  products: readonly T[],
  order: SortOrder,
): T[] {
  const sorted = [...products];
  if (order === "price-asc") sorted.sort((a, b) => a.base_price - b.base_price);
  if (order === "price-desc") sorted.sort((a, b) => b.base_price - a.base_price);
  if (order === "name") sorted.sort((a, b) => a.name.localeCompare(b.name));
  return sorted;
}
