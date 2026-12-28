import { useStore, type Language } from "./store/useStore";

// Every label in the interface. `vi` is typed from `en`, so a missing or extra key
// does not compile. Product names and descriptions come from the database.

const en = {
  tagline: "Browse the shelves, ask the shopkeeper, or search with a photo.",
  language: "Language",
};

export type Text = typeof en;

const vi: Text = {
  tagline: "Dạo các kệ hàng, hỏi người bán hoặc tìm bằng ảnh.",
  language: "Ngôn ngữ",
};

const TEXT: Record<Language, Text> = { en, vi };

export const getText = (language: Language = useStore.getState().language): Text => TEXT[language];

/** Labels for the language the shopper selected. */
export function useText() {
  const language = useStore((state) => state.language);
  return { t: TEXT[language], language };
}
