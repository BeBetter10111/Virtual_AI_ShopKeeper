// The only thing this app keeps in the browser: display settings and favorites.
// The access token, cart and orders are never written here (see store/useStore.ts).

export type Theme = "light" | "dark" | "system";
/** Groups of pop-up messages the shopper can turn off. Problems are always shown. */
export type NoticeGroup = "cart" | "orders" | "connection";

export interface Preferences {
  language: "vi" | "en";
  theme: Theme;
  highContrast: boolean;
  accessibilityMode: boolean;
  popups: Record<NoticeGroup, boolean>;
  favorites: string[];
}

export const PREFERENCES_KEY = "shopkeeper.preferences";
const FAVORITES_LIMIT = 200;

export const defaultPreferences = (): Preferences => ({
  language: "vi",
  theme: "system",
  highContrast: false,
  accessibilityMode: false,
  popups: { cart: true, orders: true, connection: true },
  favorites: [],
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Reads saved preferences; anything missing or damaged falls back to the default. */
export function parsePreferences(raw: string | null): Preferences {
  const result = defaultPreferences();
  let saved: unknown;
  try {
    saved = raw ? JSON.parse(raw) : null;
  } catch {
    return result;
  }
  if (!isRecord(saved)) return result;
  if (saved.language === "vi" || saved.language === "en") result.language = saved.language;
  if (saved.theme === "light" || saved.theme === "dark" || saved.theme === "system") result.theme = saved.theme;
  if (typeof saved.highContrast === "boolean") result.highContrast = saved.highContrast;
  if (typeof saved.accessibilityMode === "boolean") result.accessibilityMode = saved.accessibilityMode;
  if (isRecord(saved.popups)) {
    for (const group of ["cart", "orders", "connection"] as const) {
      const value = saved.popups[group];
      if (typeof value === "boolean") result.popups[group] = value;
    }
  }
  if (Array.isArray(saved.favorites)) {
    const ids = saved.favorites.filter((id): id is string => typeof id === "string");
    result.favorites = [...new Set(ids)].slice(0, FAVORITES_LIMIT);
  }
  return result;
}

/** Picks the saved fields by name, so nothing else in the store can end up on disk. */
export function serializePreferences(source: Preferences): string {
  const { language, theme, highContrast, accessibilityMode, popups, favorites } = source;
  return JSON.stringify({ language, theme, highContrast, accessibilityMode, popups, favorites });
}

// Browsers can refuse storage (private windows, blocked cookies). The app then works
// normally and forgets the settings when the page closes.

export function readPreferences(): Preferences {
  try {
    return parsePreferences(localStorage.getItem(PREFERENCES_KEY));
  } catch {
    return defaultPreferences();
  }
}

export function writePreferences(source: Preferences): void {
  try {
    localStorage.setItem(PREFERENCES_KEY, serializePreferences(source));
  } catch {
    // Not saved; see above.
  }
}
