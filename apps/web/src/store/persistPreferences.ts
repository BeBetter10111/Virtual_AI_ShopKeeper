import { PREFERENCES_KEY, parsePreferences, readPreferences, serializePreferences, writePreferences } from "../utils/preferences";
import { useStore } from "./useStore";

/**
 * Loads the saved settings and favorites into the store, then saves them whenever they
 * change. Kept apart from the store so that the store itself never touches the browser.
 */
export function startPreferences(): void {
  useStore.setState(readPreferences());
  let saved = serializePreferences(useStore.getState());
  useStore.subscribe((state) => {
    const next = serializePreferences(state);
    if (next === saved) return;
    saved = next;
    writePreferences(state);
  });
  // Another tab changed them.
  window.addEventListener("storage", (event) => {
    if (event.key === PREFERENCES_KEY) useStore.setState(parsePreferences(event.newValue));
  });
}
