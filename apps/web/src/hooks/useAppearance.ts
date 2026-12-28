import { useEffect, useSyncExternalStore } from "react";
import { useStore } from "../store/useStore";

const DARK_QUERY = "(prefers-color-scheme: dark)";

function subscribe(changed: () => void) {
  const query = window.matchMedia(DARK_QUERY);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
}

/** Whether the dark colors are in use, following the device when set to "system". */
export function useDarkMode(): boolean {
  const theme = useStore((state) => state.theme);
  const deviceDark = useSyncExternalStore(subscribe, () => window.matchMedia(DARK_QUERY).matches);
  return theme === "dark" || (theme === "system" && deviceDark);
}

/** Puts the language and color theme on <html>, so dialogs and the page edge follow too. */
export function useAppearance(): void {
  const dark = useDarkMode();
  const language = useStore((state) => state.language);
  const highContrast = useStore((state) => state.highContrast);
  useEffect(() => {
    const root = document.documentElement;
    root.lang = language;
    root.dataset.theme = highContrast ? "contrast" : dark ? "dark" : "light";
  }, [dark, language, highContrast]);
}
