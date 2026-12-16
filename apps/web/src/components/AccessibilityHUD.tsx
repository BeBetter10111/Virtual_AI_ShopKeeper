import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { useStore } from "../store/useStore";

export function AccessibilityHUD() {
  const { highContrast, accessibilityMode, toasts, connectionStatus, language } = useStore(useShallow((state) => ({
    highContrast: state.highContrast,
    accessibilityMode: state.accessibilityMode,
    toasts: state.toasts,
    connectionStatus: state.connectionStatus,
    language: state.language,
  })));
  useEffect(() => {
    if (!toasts.length) return;
    const timer = window.setTimeout(() => useStore.getState().dismissToast(toasts[0].id), 6_000);
    return () => window.clearTimeout(timer);
  }, [toasts]);

  return <div className="accessibility">
    <span role="status">Shopkeeper {connectionStatus}</span>
    <label className="check"><input type="checkbox" checked={accessibilityMode}
      onChange={(event) => useStore.getState().setAccessibilityMode(event.target.checked)} /> Accessibility mode</label>
    <label className="check"><input type="checkbox" checked={highContrast}
      onChange={(event) => useStore.getState().setHighContrast(event.target.checked)} /> High contrast</label>
    <label>Shopkeeper language <select value={language}
      onChange={(event) => useStore.getState().setLanguage(event.target.value === "vi" ? "vi" : "en")}>
      <option value="en">English</option><option value="vi">Tiếng Việt</option>
    </select></label>
    <div className="toasts" aria-live="polite">{toasts.map((toast) => <p key={toast.id}>{toast.message}</p>)}</div>
  </div>;
}
