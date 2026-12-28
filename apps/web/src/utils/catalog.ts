/** Lower case without accents, so "áo" and "AO" compare equal. */
export const foldText = (text: string): string =>
  text.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/đ/gi, "d").toLowerCase().trim();

/** True when every word of the query appears somewhere in the text. */
export function matchesQuery(text: string, query: string): boolean {
  const target = foldText(text);
  return foldText(query).split(/\s+/).every((word) => target.includes(word));
}
